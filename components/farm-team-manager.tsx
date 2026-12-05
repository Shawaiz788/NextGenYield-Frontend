import React, { useState, useEffect, useMemo } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Modal,
  TextInput,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FontFamily, CardStyle, PrimaryButtonShadow } from '@/constants/theme';
import { useApp } from '@/context/app-context';
import {
  useEmployeesQuery,
  useMyInvitationsQuery,
  useEmployeeLookupMutation,
  useAddEmployeeMutation,
  useResendInvitationMutation,
  useAssignFieldsMutation,
  useDeleteEmployeeMutation,
  useAcceptInvitationMutation,
  useRejectInvitationMutation,
  useLeaveFarmTeamMutation,
} from '@/hooks/use-employees';
import { FarmEmployeeDTO, EmployeeLookupDTO } from '@/services/api-client';

const ROLES = [
  {
    key: 'farmhand',
    labelEn: 'Farmhand',
    labelUr: 'کھیت مزدور',
    descEn: 'Scouting & canopy scans',
    descUr: 'معائنہ اور فصل کی تصاویر',
    icon: 'hand-left-outline' as const,
  },
  {
    key: 'operator',
    labelEn: 'Machine Operator',
    labelUr: 'مشین آپریٹر',
    descEn: 'Tractor, drill & irrigation',
    descUr: 'ٹریکٹر، ڈرل اور آبپاشی',
    icon: 'cog-outline' as const,
  },
  {
    key: 'agronomist',
    labelEn: 'Agronomist',
    labelUr: 'زرعی ماہر',
    descEn: 'Crop health & advisory',
    descUr: 'فصل صحت اور مشاورت',
    icon: 'leaf-outline' as const,
  },
  {
    key: 'manager',
    labelEn: 'Supervisor',
    labelUr: 'سپروائزر',
    descEn: 'Multi-field oversight',
    descUr: 'متعدد کھیتوں کی نگرانی',
    icon: 'shield-checkmark-outline' as const,
  },
];

const PAK_PHONE_REGEX = /^(03\d{9}|\+923\d{9})$/;

function normalizePhoneInput(raw: string): string {
  const cleaned = raw.replace(/[\s\-()]+/g, '');
  if (cleaned.startsWith('+92') && cleaned.length === 13) {
    return '0' + cleaned.slice(3);
  }
  return cleaned;
}

function formatRoleLabel(roleKey: string, isUrdu: boolean): string {
  const match = ROLES.find((r) => r.key === roleKey);
  if (!match) return roleKey.toUpperCase();
  return isUrdu ? match.labelUr : match.labelEn;
}

function formatRelativeDate(iso?: string | null, isUrdu = false): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(isUrdu ? 'ur-PK' : 'en-US', {
    month: 'short',
    day: 'numeric',
  });
}

interface Props {
  visible: boolean;
  onClose: () => void;
  initialTab?: 'team' | 'invitations';
}

export function FarmTeamModal({ visible, onClose, initialTab = 'team' }: Props) {
  const { language, fields, userProfile } = useApp();
  const isUrdu = language === 'ur';

  const [activeTab, setActiveTab] = useState<'team' | 'invitations'>(initialTab);

  useEffect(() => {
    if (visible) {
      setActiveTab(initialTab);
    }
  }, [visible, initialTab]);

  // Invite Employee Form State
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState('farmhand');
  const [accessAll, setAccessAll] = useState(false);
  const [selectedFieldIds, setSelectedFieldIds] = useState<string[]>([]);
  const [invitationMessage, setInvitationMessage] = useState('');
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [fieldsError, setFieldsError] = useState<string | null>(null);
  const [lookupResult, setLookupResult] = useState<EmployeeLookupDTO | null>(null);
  const [submitStatus, setSubmitStatus] = useState<'idle' | 'sending' | 'success'>('idle');

  // Assign Fields Modal State
  const [assigningEmp, setAssigningEmp] = useState<FarmEmployeeDTO | null>(null);
  const [assignFieldIds, setAssignFieldIds] = useState<string[]>([]);
  const [assignAll, setAssignAll] = useState(false);

  // Per-invitation action busy tracking
  const [busyRecordId, setBusyRecordId] = useState<string | null>(null);

  // TanStack Hooks
  const employeesQuery = useEmployeesQuery(visible);
  const invitationsQuery = useMyInvitationsQuery(visible);
  const lookupMutation = useEmployeeLookupMutation();
  const addMutation = useAddEmployeeMutation();
  const resendMutation = useResendInvitationMutation();
  const assignMutation = useAssignFieldsMutation();
  const deleteMutation = useDeleteEmployeeMutation();
  const acceptMutation = useAcceptInvitationMutation();
  const rejectMutation = useRejectInvitationMutation();
  const leaveMutation = useLeaveFarmTeamMutation();

  // Strictly manager's own fields for delegation
  const ownFields = useMemo(
    () => fields.filter((f) => (f as any).is_mine !== false && (f as any).isUserField !== false),
    [fields]
  );

  // Manager's categorized team records
  const teamRecords = employeesQuery.data || [];
  const activeMembers = useMemo(
    () => teamRecords.filter((e) => e.status === 'active'),
    [teamRecords]
  );
  const pendingOutgoing = useMemo(
    () => teamRecords.filter((e) => e.status === 'invited'),
    [teamRecords]
  );
  const declinedOutgoing = useMemo(
    () => teamRecords.filter((e) => e.status === 'rejected'),
    [teamRecords]
  );

  // Employee's categorized invitation/membership records
  const myRecords = invitationsQuery.data || [];
  const pendingIncoming = useMemo(
    () => myRecords.filter((i) => i.status === 'invited'),
    [myRecords]
  );
  const activeWorkplaces = useMemo(
    () => myRecords.filter((i) => i.status === 'active'),
    [myRecords]
  );
  const declinedIncoming = useMemo(
    () => myRecords.filter((i) => i.status === 'rejected'),
    [myRecords]
  );

  const resetInviteForm = () => {
    setPhone('');
    setName('');
    setRole('farmhand');
    setAccessAll(false);
    setSelectedFieldIds([]);
    setInvitationMessage('');
    setPhoneError(null);
    setNameError(null);
    setFieldsError(null);
    setLookupResult(null);
    setSubmitStatus('idle');
  };

  const runPhoneLookup = async (rawPhone: string) => {
    const clean = rawPhone.replace(/[\s\-()]+/g, '');
    if (!PAK_PHONE_REGEX.test(clean)) {
      setPhoneError(
        isUrdu
          ? 'درست پاکستانی موبائل نمبر درج کریں (03XXXXXXXXX یا +923XXXXXXXXX)'
          : 'Enter a valid Pakistani mobile number (03XXXXXXXXX or +923XXXXXXXXX)'
      );
      setLookupResult(null);
      return;
    }

    setPhoneError(null);
    try {
      const res = await lookupMutation.mutateAsync(clean);
      setLookupResult(res);
      if (res.found && res.full_name && !res.is_self) {
        setName(res.full_name);
        setNameError(null);
      }
      if (res.is_self) {
        setPhoneError(
          isUrdu
            ? 'آپ خود کو بطور ملازم دعوت نہیں دے سکتے۔'
            : 'You cannot invite yourself as an employee.'
        );
      } else if (res.existing_status === 'active') {
        setPhoneError(
          isUrdu
            ? 'یہ صارف پہلے سے آپ کی ٹیم کا فعال رکن ہے۔'
            : 'This person is already an active member of your farm team.'
        );
      } else if (res.existing_status === 'invited') {
        setPhoneError(
          isUrdu
            ? 'اس نمبر پر دعوت نامہ پہلے ہی بھیجا جا چکا ہے۔'
            : 'A pending invitation has already been sent to this number.'
        );
      }
    } catch (_) {
      setLookupResult(null);
    }
  };

  const handlePhoneChange = (text: string) => {
    setPhone(text);
    setPhoneError(null);
    setLookupResult(null);
    const cleaned = text.replace(/[\s\-()]+/g, '');
    if (PAK_PHONE_REGEX.test(cleaned)) {
      runPhoneLookup(cleaned);
    }
  };

  const handleSendInvitation = async () => {
    const cleanPhone = phone.replace(/[\s\-()]+/g, '');
    let hasError = false;

    if (!PAK_PHONE_REGEX.test(cleanPhone)) {
      setPhoneError(
        isUrdu
          ? 'درست پاکستانی موبائل نمبر درج کریں (03XXXXXXXXX)'
          : 'Enter a valid Pakistani mobile number (03XXXXXXXXX)'
      );
      hasError = true;
    } else if (normalizePhoneInput(cleanPhone) === normalizePhoneInput(userProfile.phoneNumber || '')) {
      setPhoneError(
        isUrdu
          ? 'آپ خود کو بطور ملازم دعوت نہیں دے سکتے۔'
          : 'You cannot invite yourself as an employee.'
      );
      hasError = true;
    } else if (lookupResult?.existing_status === 'active' || lookupResult?.existing_status === 'invited') {
      setPhoneError(
        lookupResult.existing_status === 'active'
          ? (isUrdu ? 'یہ صارف پہلے سے آپ کی ٹیم میں شامل ہے۔' : 'This person is already in your active team.')
          : (isUrdu ? 'اس نمبر پر دعوت پہلے سے زیرِ التواء ہے۔' : 'An invitation is already pending for this number.')
      );
      hasError = true;
    }

    if (!name.trim() || name.trim().length < 2) {
      setNameError(
        isUrdu ? 'ملازم کا مکمل نام درج کریں (کم از کم 2 حروف)۔' : 'Please enter employee full name (min 2 chars).'
      );
      hasError = true;
    }

    if (!accessAll && ownFields.length > 0 && selectedFieldIds.length === 0) {
      setFieldsError(
        isUrdu
          ? 'کم از کم ایک کھیت منتخب کریں یا تمام کھیتوں کی رسائی فعال کریں۔'
          : 'Select at least one field parcel or enable access to all fields.'
      );
      hasError = true;
    }

    if (hasError) return;

    setSubmitStatus('sending');
    try {
      await addMutation.mutateAsync({
        employee_name: name.trim(),
        employee_phone: normalizePhoneInput(cleanPhone),
        role,
        access_all_fields: accessAll,
        assigned_field_ids: accessAll ? [] : selectedFieldIds,
        invitation_message: invitationMessage.trim() || undefined,
      });
      setSubmitStatus('success');
      setTimeout(() => {
        setIsAddOpen(false);
        resetInviteForm();
        Alert.alert(
          isUrdu ? 'دعوت نامہ بھیج دیا گیا!' : 'Invitation Sent!',
          isUrdu
            ? `${name.trim()} کو ٹیم کا دعوت نامہ بھیج دیا گیا ہے۔ وہ اپنی ایپ میں دعوت قبول کرنے کے بعد ہی تفویض کردہ کھیت دیکھ سکیں گے۔`
            : `An invitation has been sent to ${name.trim()}. They will gain access to your assigned fields only after accepting it in their NextGenYield app.`
        );
      }, 650);
    } catch (err: any) {
      setSubmitStatus('idle');
      Alert.alert(
        isUrdu ? 'دعوت نہیں بھیجی جا سکی' : 'Could Not Send Invitation',
        err?.message || (isUrdu ? 'دوبارہ کوشش کریں۔' : 'Please try again.')
      );
    }
  };

  const handleSaveAssignments = async () => {
    if (!assigningEmp) return;
    try {
      await assignMutation.mutateAsync({
        employeeRecordId: assigningEmp.employee_record_id,
        data: {
          field_ids: assignAll ? [] : assignFieldIds,
          access_all_fields: assignAll,
        },
      });
      setAssigningEmp(null);
      Alert.alert(
        isUrdu ? 'کامیابی' : 'Assignments Updated',
        isUrdu ? 'کھیتوں کی تفویض محفوظ کر لی گئی ہے۔' : 'Field assignments have been updated.'
      );
    } catch (err: any) {
      Alert.alert(isUrdu ? 'خرابی' : 'Error', err?.message || 'Failed to update field assignments.');
    }
  };

  const handleResend = async (emp: FarmEmployeeDTO) => {
    setBusyRecordId(emp.employee_record_id);
    try {
      await resendMutation.mutateAsync(emp.employee_record_id);
      Alert.alert(
        isUrdu ? 'دعوت دوبارہ بھیج دی گئی' : 'Invitation Resent',
        isUrdu
          ? `${emp.employee_name} کو دوبارہ دعوت نامہ بھیج دیا گیا ہے۔`
          : `A fresh invitation has been sent to ${emp.employee_name}.`
      );
    } catch (err: any) {
      Alert.alert(isUrdu ? 'خرابی' : 'Error', err?.message || 'Could not resend invitation.');
    } finally {
      setBusyRecordId(null);
    }
  };

  const handleAcceptInvite = async (inv: FarmEmployeeDTO) => {
    setBusyRecordId(inv.employee_record_id);
    try {
      await acceptMutation.mutateAsync(inv.employee_record_id);
      Alert.alert(
        isUrdu ? 'دعوت قبول کر لی گئی!' : 'Invitation Accepted!',
        isUrdu
          ? `آپ اب ${inv.owner_name || 'فارم مینیجر'} کی ٹیم میں شامل ہو گئے ہیں۔ تفویض کردہ کھیت اب آپ کے ڈیش بورڈ اور نقشے پر دستیاب ہیں۔`
          : `You have joined ${inv.owner_name || 'the farm manager'}'s team. Delegated fields are now available on your Dashboard and Map.`
      );
    } catch (err: any) {
      Alert.alert(isUrdu ? 'خرابی' : 'Error', err?.message || 'Could not accept invitation.');
    } finally {
      setBusyRecordId(null);
    }
  };

  const handleRejectInvite = (inv: FarmEmployeeDTO) => {
    Alert.alert(
      isUrdu ? 'دعوت مسترد کریں؟' : 'Decline Invitation?',
      isUrdu
        ? `کیا آپ ${inv.owner_name || 'فارم مینیجر'} کی طرف سے بھیجا گیا دعوت نامہ مسترد کرنا چاہتے ہیں؟`
        : `Decline the farm team invitation from ${inv.owner_name || 'this manager'}? You will not be granted access to their fields.`,
      [
        { text: isUrdu ? 'منسوخ' : 'Cancel', style: 'cancel' },
        {
          text: isUrdu ? 'مسترد کریں' : 'Decline',
          style: 'destructive',
          onPress: async () => {
            setBusyRecordId(inv.employee_record_id);
            try {
              await rejectMutation.mutateAsync(inv.employee_record_id);
            } catch (err: any) {
              Alert.alert(isUrdu ? 'خرابی' : 'Error', err?.message || 'Failed to decline invitation.');
            } finally {
              setBusyRecordId(null);
            }
          },
        },
      ]
    );
  };

  const handleLeaveTeam = (membership: FarmEmployeeDTO) => {
    Alert.alert(
      isUrdu ? 'فارم ٹیم چھوڑیں؟' : 'Leave Farm Team?',
      isUrdu
        ? `کیا آپ واقعی ${membership.owner_name || 'فارم مینیجر'} کی ٹیم چھوڑنا چاہتے ہیں؟ ان کے کھیت آپ کی ایپ سے ہٹ جائیں گے۔`
        : `Are you sure you want to leave ${membership.owner_name || 'this manager'}'s team? Their delegated fields will be removed from your app.`,
      [
        { text: isUrdu ? 'منسوخ' : 'Cancel', style: 'cancel' },
        {
          text: isUrdu ? 'ٹیم چھوڑیں' : 'Leave Team',
          style: 'destructive',
          onPress: async () => {
            setBusyRecordId(membership.employee_record_id);
            try {
              await leaveMutation.mutateAsync(membership.employee_record_id);
            } catch (err: any) {
              Alert.alert(isUrdu ? 'خرابی' : 'Error', err?.message || 'Failed to leave team.');
            } finally {
              setBusyRecordId(null);
            }
          },
        },
      ]
    );
  };

  const toggleFieldSelect = (fieldId: string) => {
    setFieldsError(null);
    setSelectedFieldIds((prev) =>
      prev.includes(fieldId) ? prev.filter((id) => id !== fieldId) : [...prev, fieldId]
    );
  };

  const toggleAssignFieldSelect = (fieldId: string) => {
    setAssignFieldIds((prev) =>
      prev.includes(fieldId) ? prev.filter((id) => id !== fieldId) : [...prev, fieldId]
    );
  };

  const renderStatusPill = (status: string) => {
    if (status === 'active') {
      return (
        <View style={[styles.statusPill, styles.statusPillActive]}>
          <Ionicons name="checkmark-circle" size={12} color="#15803D" />
          <Text style={[styles.statusPillText, { color: '#15803D' }]}>
            {isUrdu ? 'فعال رکن' : 'Active'}
          </Text>
        </View>
      );
    }
    if (status === 'invited') {
      return (
        <View style={[styles.statusPill, styles.statusPillPending]}>
          <Ionicons name="time-outline" size={12} color="#B45309" />
          <Text style={[styles.statusPillText, { color: '#B45309' }]}>
            {isUrdu ? 'دعوت زیرِ التواء' : 'Pending Invite'}
          </Text>
        </View>
      );
    }
    return (
      <View style={[styles.statusPill, styles.statusPillRejected]}>
        <Ionicons name="close-circle-outline" size={12} color="#B91C1C" />
        <Text style={[styles.statusPillText, { color: '#B91C1C' }]}>
          {isUrdu ? 'مسترد شدہ' : 'Declined'}
        </Text>
      </View>
    );
  };

  const renderManagerEmployeeCard = (emp: FarmEmployeeDTO) => {
    const isBusy = busyRecordId === emp.employee_record_id;
    return (
      <View key={emp.employee_record_id} style={styles.employeeCard}>
        <View style={styles.employeeCardHeader}>
          <View
            style={[
              styles.avatar,
              emp.status === 'invited' && { backgroundColor: '#FEF3C7' },
              emp.status === 'rejected' && { backgroundColor: '#FEE2E2' },
            ]}>
            <Text
              style={[
                styles.avatarText,
                emp.status === 'invited' && { color: '#B45309' },
                emp.status === 'rejected' && { color: '#B91C1C' },
              ]}>
              {emp.employee_name.charAt(0).toUpperCase()}
            </Text>
          </View>
          <View style={{ flex: 1, marginLeft: 12 }}>
            <View style={styles.nameRow}>
              <Text style={styles.empName} numberOfLines={1}>
                {emp.employee_name}
              </Text>
              {renderStatusPill(emp.status)}
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.empPhone}>📞 {emp.employee_phone}</Text>
              <Text style={styles.metaDot}>·</Text>
              <Text style={styles.roleInlineText}>{formatRoleLabel(emp.role, isUrdu)}</Text>
            </View>
            {emp.status === 'invited' && (
              <Text style={styles.accountHintText}>
                {emp.is_registered_user
                  ? (isUrdu ? '✓ NextGenYield صارف — ایپ میں دعوت بھیج دی گئی' : '✓ Registered user — waiting for acceptance')
                  : (isUrdu ? 'رجسٹریشن کا انتظار — سائن اپ کرتے ہی دعوت نظر آئے گی' : 'Awaiting sign-up — will see invite upon registering')}
              </Text>
            )}
          </View>
        </View>

        {emp.invitation_message ? (
          <View style={styles.noteBubble}>
            <Ionicons name="chatbox-ellipses-outline" size={13} color="#64748B" />
            <Text style={styles.noteBubbleText}>"{emp.invitation_message}"</Text>
          </View>
        ) : null}

        {/* Assigned Fields Section */}
        <View style={styles.assignedFieldsBox}>
          <Text style={styles.assignedLabel}>
            {emp.status === 'active'
              ? (isUrdu ? 'تفویض کردہ کھیت:' : 'Delegated Fields:')
              : (isUrdu ? 'منظوری پر ملنے والے کھیت:' : 'Fields Upon Acceptance:')}
          </Text>
          {emp.access_all_fields ? (
            <View style={styles.allFieldsBadge}>
              <Ionicons name="globe-outline" size={14} color="#16A34A" />
              <Text style={styles.allFieldsBadgeText}>
                {isUrdu ? 'تمام کھیتوں تک رسائی' : 'Access to ALL Fields'}
              </Text>
            </View>
          ) : emp.assigned_fields && emp.assigned_fields.length > 0 ? (
            <View style={styles.fieldsPillsWrap}>
              {emp.assigned_fields.map((af) => (
                <View key={af.assignment_id} style={styles.fieldPill}>
                  <Ionicons name="leaf-outline" size={12} color="#16A34A" />
                  <Text style={styles.fieldPillText}>{af.field_name || af.field_id}</Text>
                </View>
              ))}
            </View>
          ) : (
            <Text style={styles.noFieldsText}>
              {isUrdu ? 'ابھی کوئی کھیت نہیں سونپا گیا' : 'No specific fields selected yet'}
            </Text>
          )}
        </View>

        {/* Contextual Actions */}
        <View style={styles.cardActionsRow}>
          {emp.status === 'rejected' ? (
            <TouchableOpacity
              style={[styles.assignFieldsBtn, { backgroundColor: '#DCFCE7' }]}
              disabled={isBusy}
              onPress={() => handleResend(emp)}>
              {isBusy ? (
                <ActivityIndicator size="small" color="#16A34A" />
              ) : (
                <>
                  <Ionicons name="refresh-outline" size={15} color="#16A34A" />
                  <Text style={styles.assignFieldsBtnText}>
                    {isUrdu ? 'دوبارہ دعوت بھیجیں' : 'Resend Invite'}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={styles.assignFieldsBtn}
              onPress={() => {
                setAssigningEmp(emp);
                setAssignAll(emp.access_all_fields);
                setAssignFieldIds(emp.assigned_fields?.map((f) => f.field_id) || []);
              }}>
              <Ionicons name="options-outline" size={15} color="#16A34A" />
              <Text style={styles.assignFieldsBtnText}>
                {isUrdu ? 'کھیت تبدیل کریں' : 'Edit Fields'}
              </Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={styles.deleteEmpBtn}
            onPress={() => {
              const isInvite = emp.status === 'invited';
              Alert.alert(
                isInvite
                  ? (isUrdu ? 'دعوت منسوخ کریں' : 'Cancel Invitation')
                  : (isUrdu ? 'ملازم ہٹائیں' : 'Remove Employee'),
                isInvite
                  ? (isUrdu
                      ? `کیا آپ ${emp.employee_name} کو بھیجی گئی دعوت منسوخ کرنا چاہتے ہیں؟`
                      : `Cancel the pending invitation for ${emp.employee_name}?`)
                  : (isUrdu
                      ? `کیا آپ ${emp.employee_name} کو فارم ٹیم سے نکالنا چاہتے ہیں؟`
                      : `Remove ${emp.employee_name} from your team and revoke field access?`),
                [
                  { text: isUrdu ? 'نہیں' : 'Cancel', style: 'cancel' },
                  {
                    text: isInvite ? (isUrdu ? 'منسوخ کریں' : 'Cancel Invite') : (isUrdu ? 'ہٹائیں' : 'Remove'),
                    style: 'destructive',
                    onPress: () => deleteMutation.mutate(emp.employee_record_id),
                  },
                ]
              );
            }}>
            <Ionicons name="trash-outline" size={16} color="#EF4444" />
            <Text style={styles.deleteEmpBtnText}>
              {emp.status === 'invited'
                ? (isUrdu ? 'منسوخ' : 'Cancel')
                : (isUrdu ? 'ہٹائیں' : 'Remove')}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  return (
    <Modal visible={visible} animationType="slide" transparent={false} statusBarTranslucent onRequestClose={onClose}>
      <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <Ionicons name="close" size={22} color="#0F172A" />
          </TouchableOpacity>
          <View style={styles.headerTitleWrap}>
            <Text style={styles.headerTitle}>
              {isUrdu ? 'فارم ٹیم اور دعوت نامے' : 'Farm Team & Invitations'}
            </Text>
            <Text style={styles.headerSubtitle}>
              {isUrdu
                ? 'ملازمین کو دعوت دیں یا موصول شدہ دعوت نامے قبول کریں'
                : 'Invite workers or respond to team invitations'}
            </Text>
          </View>
          {activeTab === 'team' && (
            <TouchableOpacity
              style={styles.addBtnTop}
              onPress={() => {
                resetInviteForm();
                setIsAddOpen(true);
              }}>
              <Ionicons name="person-add-outline" size={15} color="#FFFFFF" />
              <Text style={styles.addBtnTopText}>{isUrdu ? 'دعوت دیں' : 'Invite'}</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Manager / Employee Segmented Switcher */}
        <View style={styles.tabBarWrap}>
          <TouchableOpacity
            style={[styles.tabBtn, activeTab === 'team' && styles.tabBtnActive]}
            onPress={() => setActiveTab('team')}
            activeOpacity={0.8}>
            <Ionicons
              name="people-outline"
              size={16}
              color={activeTab === 'team' ? '#16A34A' : '#64748B'}
            />
            <Text style={[styles.tabBtnText, activeTab === 'team' && styles.tabBtnTextActive]}>
              {isUrdu ? 'میری ٹیم (مینیجر)' : 'My Team'}
            </Text>
            {teamRecords.length > 0 && (
              <View style={[styles.tabCountBadge, activeTab === 'team' && styles.tabCountBadgeActive]}>
                <Text style={[styles.tabCountText, activeTab === 'team' && styles.tabCountTextActive]}>
                  {teamRecords.length}
                </Text>
              </View>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.tabBtn, activeTab === 'invitations' && styles.tabBtnActive]}
            onPress={() => setActiveTab('invitations')}
            activeOpacity={0.8}>
            <Ionicons
              name="mail-unread-outline"
              size={16}
              color={activeTab === 'invitations' ? '#16A34A' : '#64748B'}
            />
            <Text style={[styles.tabBtnText, activeTab === 'invitations' && styles.tabBtnTextActive]}>
              {isUrdu ? 'دعوت نامے اور کام' : 'Invitations & Work'}
            </Text>
            {pendingIncoming.length > 0 && (
              <View style={styles.pendingAlertBadge}>
                <Text style={styles.pendingAlertBadgeText}>{pendingIncoming.length}</Text>
              </View>
            )}
          </TouchableOpacity>
        </View>

        {/* ─── TAB 1: MANAGER PERSPECTIVE (MY TEAM) ─── */}
        {activeTab === 'team' ? (
          <ScrollView style={styles.bodyScroll} contentContainerStyle={styles.bodyContent}>
            {/* Summary Strip */}
            <View style={styles.summaryStrip}>
              <View style={styles.summaryTile}>
                <Text style={[styles.summaryNum, { color: '#16A34A' }]}>{activeMembers.length}</Text>
                <Text style={styles.summaryLbl}>{isUrdu ? 'فعال ملازمین' : 'Active'}</Text>
              </View>
              <View style={styles.summaryDivider} />
              <View style={styles.summaryTile}>
                <Text style={[styles.summaryNum, { color: '#D97706' }]}>{pendingOutgoing.length}</Text>
                <Text style={styles.summaryLbl}>{isUrdu ? 'زیرِ التواء' : 'Pending'}</Text>
              </View>
              <View style={styles.summaryDivider} />
              <View style={styles.summaryTile}>
                <Text style={[styles.summaryNum, { color: '#64748B' }]}>{declinedOutgoing.length}</Text>
                <Text style={styles.summaryLbl}>{isUrdu ? 'مسترد شدہ' : 'Declined'}</Text>
              </View>
            </View>

            {/* Consent Info Strip */}
            <View style={styles.infoBanner}>
              <Ionicons name="shield-checkmark-outline" size={16} color="#0284C7" />
              <Text style={styles.infoBannerText}>
                {isUrdu
                  ? 'ملازم کو شامل کرنے پر دعوت نامہ بھیجا جاتا ہے۔ جب تک وہ اپنی ایپ سے دعوت قبول نہ کرے، اسے آپ کے کھیت نظر نہیں آئیں گے۔'
                  : 'Inviting an employee sends an in-app request. They will only access your fields after explicitly accepting it in their app.'}
              </Text>
            </View>

            {employeesQuery.isLoading ? (
              <View style={styles.centerLoading}>
                <ActivityIndicator size="large" color="#16A34A" />
                <Text style={styles.loadingText}>{isUrdu ? 'ٹیم لوڈ ہو رہی ہے...' : 'Loading farm team...'}</Text>
              </View>
            ) : teamRecords.length === 0 ? (
              <View style={styles.emptyBox}>
                <MaterialCommunityIcons name="account-group-outline" size={52} color="#94A3B8" />
                <Text style={styles.emptyTitle}>
                  {isUrdu ? 'ابھی کوئی ملازم مدعو نہیں کیا گیا' : 'No Team Members Invited Yet'}
                </Text>
                <Text style={styles.emptyDesc}>
                  {isUrdu
                    ? 'اپنے مزدور، ٹریکٹر آپریٹر یا سپروائزر کو ان کے موبائل نمبر پر دعوت بھیجیں تاکہ وہ تفویض کردہ کھیتوں کی نگرانی کر سکیں۔'
                    : 'Invite farmhands, tractor operators, or supervisors via their Pakistani mobile number so they can scout and scan assigned fields.'}
                </Text>
                <TouchableOpacity
                  style={styles.emptyActionBtn}
                  onPress={() => {
                    resetInviteForm();
                    setIsAddOpen(true);
                  }}>
                  <Ionicons name="paper-plane-outline" size={16} color="#FFFFFF" />
                  <Text style={styles.emptyActionBtnText}>
                    {isUrdu ? 'پہلا دعوت نامہ بھیجیں' : 'Send First Invitation'}
                  </Text>
                </TouchableOpacity>
              </View>
            ) : (
              <>
                {pendingOutgoing.length > 0 && (
                  <View style={styles.groupSection}>
                    <Text style={styles.groupHeader}>
                      {isUrdu ? `زیرِ التواء دعوت نامے (${pendingOutgoing.length})` : `Pending Invitations (${pendingOutgoing.length})`}
                    </Text>
                    {pendingOutgoing.map(renderManagerEmployeeCard)}
                  </View>
                )}

                {activeMembers.length > 0 && (
                  <View style={styles.groupSection}>
                    <Text style={styles.groupHeader}>
                      {isUrdu ? `فعال فارم ٹیم (${activeMembers.length})` : `Active Farm Team (${activeMembers.length})`}
                    </Text>
                    {activeMembers.map(renderManagerEmployeeCard)}
                  </View>
                )}

                {declinedOutgoing.length > 0 && (
                  <View style={styles.groupSection}>
                    <Text style={styles.groupHeader}>
                      {isUrdu ? `مسترد شدہ دعوت نامے (${declinedOutgoing.length})` : `Declined Invitations (${declinedOutgoing.length})`}
                    </Text>
                    {declinedOutgoing.map(renderManagerEmployeeCard)}
                  </View>
                )}
              </>
            )}
          </ScrollView>
        ) : (
          /* ─── TAB 2: EMPLOYEE PERSPECTIVE (INVITATIONS & WORK) ─── */
          <ScrollView style={styles.bodyScroll} contentContainerStyle={styles.bodyContent}>
            {invitationsQuery.isLoading ? (
              <View style={styles.centerLoading}>
                <ActivityIndicator size="large" color="#16A34A" />
                <Text style={styles.loadingText}>
                  {isUrdu ? 'دعوت نامے لوڈ ہو رہے ہیں...' : 'Loading invitations...'}
                </Text>
              </View>
            ) : myRecords.length === 0 ? (
              <View style={styles.emptyBox}>
                <Ionicons name="mail-open-outline" size={50} color="#94A3B8" />
                <Text style={styles.emptyTitle}>
                  {isUrdu ? 'کوئی دعوت نامہ موصول نہیں ہوا' : 'No Team Invitations Yet'}
                </Text>
                <Text style={styles.emptyDesc}>
                  {isUrdu
                    ? `جب کوئی فارم مینیجر آپ کے نمبر (${userProfile.phoneNumber || 'رجسٹرڈ نمبر'}) پر دعوت بھیجے گا تو آپ یہاں سے اسے قبول یا مسترد کر سکیں گے۔`
                    : `When a farm manager invites you using your registered phone (${userProfile.phoneNumber || 'your phone'}), it will appear here for you to accept or decline.`}
                </Text>
              </View>
            ) : (
              <>
                {/* Pending Incoming Invitations */}
                {pendingIncoming.length > 0 && (
                  <View style={styles.groupSection}>
                    <Text style={styles.groupHeader}>
                      {isUrdu
                        ? `جواب کے منتظر دعوت نامے (${pendingIncoming.length})`
                        : `Action Required — Pending Invitations (${pendingIncoming.length})`}
                    </Text>
                    {pendingIncoming.map((inv) => {
                      const isBusy = busyRecordId === inv.employee_record_id;
                      return (
                        <View key={inv.employee_record_id} style={styles.incomingInviteCard}>
                          <View style={styles.inviteTopRow}>
                            <View style={styles.managerAvatar}>
                              <Text style={styles.managerAvatarText}>
                                {(inv.owner_name || 'M').charAt(0).toUpperCase()}
                              </Text>
                            </View>
                            <View style={{ flex: 1, marginLeft: 12 }}>
                              <Text style={styles.inviteManagerName}>
                                {inv.owner_name || (isUrdu ? 'فارم مینیجر' : 'Farm Manager')}
                              </Text>
                              <Text style={styles.inviteManagerMeta}>
                                📍 {inv.owner_district || 'Punjab'} · 📞 {inv.owner_phone || ''}
                              </Text>
                            </View>
                            <View style={styles.inviteDateChip}>
                              <Text style={styles.inviteDateText}>
                                {formatRelativeDate(inv.invited_at || inv.created_at, isUrdu)}
                              </Text>
                            </View>
                          </View>

                          <View style={styles.inviteRoleRow}>
                            <Ionicons name="briefcase-outline" size={14} color="#15803D" />
                            <Text style={styles.inviteRoleLabel}>
                              {isUrdu ? 'پیش کردہ عہدہ:' : 'Offered Role:'}{' '}
                              <Text style={{ fontFamily: FontFamily.bold }}>
                                {formatRoleLabel(inv.role, isUrdu)}
                              </Text>
                            </Text>
                          </View>

                          {inv.invitation_message ? (
                            <View style={styles.noteBubble}>
                              <Ionicons name="chatbox-ellipses-outline" size={13} color="#64748B" />
                              <Text style={styles.noteBubbleText}>"{inv.invitation_message}"</Text>
                            </View>
                          ) : null}

                          <View style={styles.assignedFieldsBox}>
                            <Text style={styles.assignedLabel}>
                              {isUrdu ? 'شامل کھیت:' : 'Included Field Access:'}
                            </Text>
                            {inv.access_all_fields ? (
                              <View style={styles.allFieldsBadge}>
                                <Ionicons name="globe-outline" size={14} color="#16A34A" />
                                <Text style={styles.allFieldsBadgeText}>
                                  {isUrdu ? 'مینیجر کے تمام کھیت' : 'All Manager Fields'}
                                </Text>
                              </View>
                            ) : inv.assigned_fields && inv.assigned_fields.length > 0 ? (
                              <View style={styles.fieldsPillsWrap}>
                                {inv.assigned_fields.map((af) => (
                                  <View key={af.assignment_id} style={styles.fieldPill}>
                                    <Ionicons name="leaf-outline" size={12} color="#16A34A" />
                                    <Text style={styles.fieldPillText}>{af.field_name || af.field_id}</Text>
                                  </View>
                                ))}
                              </View>
                            ) : (
                              <Text style={styles.noFieldsText}>
                                {isUrdu ? 'مینیجر قبولیت کے بعد کھیت تفویض کریں گے' : 'Manager will assign specific fields'}
                              </Text>
                            )}
                          </View>

                          <View style={styles.inviteDecisionRow}>
                            <TouchableOpacity
                              style={[styles.rejectBtn, isBusy && { opacity: 0.6 }]}
                              disabled={isBusy}
                              onPress={() => handleRejectInvite(inv)}>
                              <Ionicons name="close-outline" size={17} color="#DC2626" />
                              <Text style={styles.rejectBtnText}>
                                {isUrdu ? 'مسترد کریں' : 'Decline'}
                              </Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                              style={[styles.acceptBtn, isBusy && { opacity: 0.7 }]}
                              disabled={isBusy}
                              onPress={() => handleAcceptInvite(inv)}>
                              {isBusy ? (
                                <ActivityIndicator size="small" color="#FFFFFF" />
                              ) : (
                                <>
                                  <Ionicons name="checkmark-circle-outline" size={17} color="#FFFFFF" />
                                  <Text style={styles.acceptBtnText}>
                                    {isUrdu ? 'دعوت قبول کریں' : 'Accept Invitation'}
                                  </Text>
                                </>
                              )}
                            </TouchableOpacity>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}

                {/* Active Workplaces (Farms I Work For) */}
                {activeWorkplaces.length > 0 && (
                  <View style={styles.groupSection}>
                    <Text style={styles.groupHeader}>
                      {isUrdu
                        ? `جن فارمز پر میں کام کر رہا ہوں (${activeWorkplaces.length})`
                        : `Active Farm Teams (${activeWorkplaces.length})`}
                    </Text>
                    {activeWorkplaces.map((m) => {
                      const isBusy = busyRecordId === m.employee_record_id;
                      return (
                        <View key={m.employee_record_id} style={styles.employeeCard}>
                          <View style={styles.employeeCardHeader}>
                            <View style={styles.avatar}>
                              <Text style={styles.avatarText}>
                                {(m.owner_name || 'F').charAt(0).toUpperCase()}
                              </Text>
                            </View>
                            <View style={{ flex: 1, marginLeft: 12 }}>
                              <View style={styles.nameRow}>
                                <Text style={styles.empName} numberOfLines={1}>
                                  {m.owner_name || (isUrdu ? 'فارم مینیجر' : 'Farm Manager')}
                                </Text>
                                {renderStatusPill('active')}
                              </View>
                              <Text style={styles.empPhone}>
                                📍 {m.owner_district || 'Punjab'} · {formatRoleLabel(m.role, isUrdu)}
                              </Text>
                            </View>
                          </View>

                          <View style={styles.assignedFieldsBox}>
                            <Text style={styles.assignedLabel}>
                              {isUrdu ? 'میرے ذمے کھیت:' : 'My Assigned Fields:'}
                            </Text>
                            {m.access_all_fields ? (
                              <View style={styles.allFieldsBadge}>
                                <Ionicons name="globe-outline" size={14} color="#16A34A" />
                                <Text style={styles.allFieldsBadgeText}>
                                  {isUrdu ? 'تمام کھیتوں تک رسائی' : 'Access to ALL Fields'}
                                </Text>
                              </View>
                            ) : m.assigned_fields && m.assigned_fields.length > 0 ? (
                              <View style={styles.fieldsPillsWrap}>
                                {m.assigned_fields.map((af) => (
                                  <View key={af.assignment_id} style={styles.fieldPill}>
                                    <Ionicons name="leaf-outline" size={12} color="#16A34A" />
                                    <Text style={styles.fieldPillText}>{af.field_name || af.field_id}</Text>
                                  </View>
                                ))}
                              </View>
                            ) : (
                              <Text style={styles.noFieldsText}>
                                {isUrdu ? 'کوئی کھیت تفویض نہیں' : 'No fields assigned yet'}
                              </Text>
                            )}
                          </View>

                          <View style={styles.cardActionsRow}>
                            <Text style={styles.joinedDateText}>
                              {isUrdu ? 'شامل ہوئے:' : 'Joined'} {formatRelativeDate(m.responded_at || m.created_at, isUrdu)}
                            </Text>
                            <TouchableOpacity
                              style={styles.deleteEmpBtn}
                              disabled={isBusy}
                              onPress={() => handleLeaveTeam(m)}>
                              {isBusy ? (
                                <ActivityIndicator size="small" color="#EF4444" />
                              ) : (
                                <>
                                  <Ionicons name="exit-outline" size={16} color="#EF4444" />
                                  <Text style={styles.deleteEmpBtnText}>
                                    {isUrdu ? 'ٹیم چھوڑیں' : 'Leave Team'}
                                  </Text>
                                </>
                              )}
                            </TouchableOpacity>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}

                {/* Declined Invitations History */}
                {declinedIncoming.length > 0 && (
                  <View style={styles.groupSection}>
                    <Text style={styles.groupHeader}>
                      {isUrdu
                        ? `مسترد شدہ دعوت نامے (${declinedIncoming.length})`
                        : `Declined Invitations (${declinedIncoming.length})`}
                    </Text>
                    {declinedIncoming.map((d) => (
                      <View key={d.employee_record_id} style={[styles.employeeCard, { opacity: 0.78 }]}>
                        <View style={styles.employeeCardHeader}>
                          <View style={[styles.avatar, { backgroundColor: '#F1F5F9' }]}>
                            <Text style={[styles.avatarText, { color: '#64748B' }]}>
                              {(d.owner_name || 'M').charAt(0).toUpperCase()}
                            </Text>
                          </View>
                          <View style={{ flex: 1, marginLeft: 12 }}>
                            <View style={styles.nameRow}>
                              <Text style={styles.empName}>{d.owner_name || 'Farm Manager'}</Text>
                              {renderStatusPill('rejected')}
                            </View>
                            <Text style={styles.empPhone}>
                              {formatRoleLabel(d.role, isUrdu)} · {d.owner_district || 'Punjab'}
                            </Text>
                          </View>
                        </View>
                      </View>
                    ))}
                  </View>
                )}
              </>
            )}
          </ScrollView>
        )}

        {/* ─── INVITE EMPLOYEE MODAL (MANAGER FLOW) ─── */}
        <Modal
          visible={isAddOpen}
          animationType="slide"
          transparent={false}
          statusBarTranslucent
          onRequestClose={() => setIsAddOpen(false)}>
          <SafeAreaView style={styles.modalFullContainer} edges={['top', 'bottom']}>
            <KeyboardAvoidingView
              style={{ flex: 1 }}
              behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
              <View style={styles.header}>
                <TouchableOpacity onPress={() => setIsAddOpen(false)} style={styles.closeBtn}>
                  <Ionicons name="arrow-back" size={22} color="#0F172A" />
                </TouchableOpacity>
                <View style={styles.headerTitleWrap}>
                  <Text style={styles.headerTitle}>
                    {isUrdu ? 'نیا ملازم مدعو کریں' : 'Invite Farm Employee'}
                  </Text>
                  <Text style={styles.headerSubtitle}>
                    {isUrdu
                      ? 'موبائل نمبر، عہدہ اور کھیتوں کی رسائی منتخب کریں'
                      : 'Send an invitation they can accept in their app'}
                  </Text>
                </View>
              </View>

              <ScrollView
                style={styles.bodyScroll}
                contentContainerStyle={styles.bodyContent}
                keyboardShouldPersistTaps="handled">
                {/* Step 1: Phone Number + Live Account Lookup */}
                <Text style={styles.stepTitle}>
                  {isUrdu ? '1. ملازم کا موبائل نمبر (پاکستانی) *' : '1. Employee Mobile Number *'}
                </Text>
                <View style={styles.phoneInputRow}>
                  <TextInput
                    style={[
                      styles.textInput,
                      { flex: 1 },
                      phoneError ? styles.textInputError : null,
                    ]}
                    keyboardType="phone-pad"
                    value={phone}
                    onChangeText={handlePhoneChange}
                    placeholder="03001234567"
                    placeholderTextColor="#94A3B8"
                    maxLength={14}
                  />
                  <TouchableOpacity
                    style={styles.lookupBtn}
                    disabled={lookupMutation.isPending}
                    onPress={() => runPhoneLookup(phone)}>
                    {lookupMutation.isPending ? (
                      <ActivityIndicator size="small" color="#16A34A" />
                    ) : (
                      <>
                        <Ionicons name="search-outline" size={16} color="#16A34A" />
                        <Text style={styles.lookupBtnText}>{isUrdu ? 'چیک کریں' : 'Verify'}</Text>
                      </>
                    )}
                  </TouchableOpacity>
                </View>
                {phoneError ? <Text style={styles.errorHint}>{phoneError}</Text> : null}

                {/* Live Lookup Feedback Card */}
                {lookupResult && !phoneError && (
                  <View
                    style={[
                      styles.lookupCard,
                      lookupResult.found ? styles.lookupCardFound : styles.lookupCardNotFound,
                    ]}>
                    <Ionicons
                      name={lookupResult.found ? 'checkmark-circle' : 'information-circle'}
                      size={18}
                      color={lookupResult.found ? '#16A34A' : '#0284C7'}
                    />
                    <View style={{ flex: 1, marginLeft: 8 }}>
                      <Text
                        style={[
                          styles.lookupCardTitle,
                          { color: lookupResult.found ? '#15803D' : '#0369A1' },
                        ]}>
                        {lookupResult.found
                          ? (isUrdu
                              ? `NextGenYield اکاؤنٹ مل گیا: ${lookupResult.full_name}`
                              : `Registered Account Found: ${lookupResult.full_name}`)
                          : (isUrdu
                              ? 'ابھی تک ایپ اکاؤنٹ نہیں بنا'
                              : 'Not Registered on NextGenYield Yet')}
                      </Text>
                      <Text style={styles.lookupCardSub}>
                        {lookupResult.found
                          ? (isUrdu
                              ? `ضلع: ${lookupResult.district || 'پنجاب'} — دعوت فوری ان کی ایپ میں پہنچ جائے گی۔`
                              : `District: ${lookupResult.district || 'Punjab'} — Invite will appear immediately in their app.`)
                          : (isUrdu
                              ? 'آپ پھر بھی دعوت بھیج سکتے ہیں۔ جب وہ اس نمبر سے سائن اپ کریں گے تو دعوت فوراً نظر آ جائے گی۔'
                              : 'You can still send the invite. It will appear automatically as soon as they register with this phone.')}
                      </Text>
                    </View>
                  </View>
                )}

                {/* Step 2: Name & Role */}
                <Text style={styles.stepTitle}>
                  {isUrdu ? '2. ملازم کا نام اور عہدہ *' : '2. Name & Role *'}
                </Text>
                <TextInput
                  style={[styles.textInput, nameError ? styles.textInputError : null]}
                  value={name}
                  onChangeText={(txt) => {
                    setName(txt);
                    setNameError(null);
                  }}
                  placeholder={isUrdu ? 'مثلاً محمد اسلم' : 'e.g. Muhammad Aslam'}
                  placeholderTextColor="#94A3B8"
                />
                {nameError ? <Text style={styles.errorHint}>{nameError}</Text> : null}

                <View style={styles.roleGrid}>
                  {ROLES.map((r) => {
                    const active = role === r.key;
                    return (
                      <TouchableOpacity
                        key={r.key}
                        style={[styles.roleCardOption, active && styles.roleCardOptionActive]}
                        onPress={() => setRole(r.key)}
                        activeOpacity={0.8}>
                        <Ionicons
                          name={r.icon}
                          size={18}
                          color={active ? '#16A34A' : '#64748B'}
                        />
                        <Text
                          style={[styles.roleCardTitle, active && styles.roleCardTitleActive]}
                          numberOfLines={1}>
                          {isUrdu ? r.labelUr : r.labelEn}
                        </Text>
                        <Text style={styles.roleCardDesc} numberOfLines={1}>
                          {isUrdu ? r.descUr : r.descEn}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {/* Step 3: Field Delegation */}
                <Text style={styles.stepTitle}>
                  {isUrdu ? '3. کھیتوں کی رسائی منتخب کریں' : '3. Field Access Scope'}
                </Text>

                <TouchableOpacity
                  style={[styles.accessAllToggleRow, accessAll && styles.accessAllToggleRowActive]}
                  onPress={() => {
                    setAccessAll(!accessAll);
                    setFieldsError(null);
                  }}>
                  <Ionicons
                    name={accessAll ? 'checkbox' : 'square-outline'}
                    size={22}
                    color={accessAll ? '#16A34A' : '#94A3B8'}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.accessAllToggleText}>
                      {isUrdu ? 'تمام کھیتوں تک رسائی دیں' : 'Grant access to ALL my fields'}
                    </Text>
                    <Text style={styles.accessAllToggleSub}>
                      {isUrdu ? 'سپروائزر یا فارم مینیجر کے لیے موزوں' : 'Best for supervisors overseeing the whole farm'}
                    </Text>
                  </View>
                </TouchableOpacity>

                {!accessAll && (
                  <View style={{ marginTop: 6 }}>
                    {ownFields.length === 0 ? (
                      <View style={styles.noFieldsNotice}>
                        <Ionicons name="map-outline" size={16} color="#64748B" />
                        <Text style={styles.noFieldsNoticeText}>
                          {isUrdu
                            ? 'ابھی آپ کا کوئی کھیت نقشے پر درج نہیں۔ آپ دعوت بھیج سکتے ہیں اور بعد میں کھیت تفویض کر سکتے ہیں۔'
                            : 'You have no demarcated fields yet. You can still send the invite and assign fields later.'}
                        </Text>
                      </View>
                    ) : (
                      ownFields.map((f) => {
                        const isSelected = selectedFieldIds.includes(f.id);
                        return (
                          <TouchableOpacity
                            key={f.id}
                            style={[styles.fieldCheckboxRow, isSelected && styles.fieldCheckboxRowActive]}
                            onPress={() => toggleFieldSelect(f.id)}>
                            <Ionicons
                              name={isSelected ? 'checkbox' : 'square-outline'}
                              size={20}
                              color={isSelected ? '#16A34A' : '#94A3B8'}
                            />
                            <View style={{ marginLeft: 10, flex: 1 }}>
                              <Text style={styles.fieldCheckboxName}>{f.displayName || f.code}</Text>
                              <Text style={styles.fieldCheckboxMeta}>
                                {f.areaAcres} acres · {f.soilTexture || 'Clay Loam'}
                              </Text>
                            </View>
                          </TouchableOpacity>
                        );
                      })
                    )}
                  </View>
                )}
                {fieldsError ? <Text style={styles.errorHint}>{fieldsError}</Text> : null}

                {/* Step 4: Optional Note */}
                <Text style={styles.stepTitle}>
                  {isUrdu ? '4. دعوت کے ساتھ پیغام (اختیاری)' : '4. Personal Note (Optional)'}
                </Text>
                <TextInput
                  style={[styles.textInput, styles.textArea]}
                  value={invitationMessage}
                  onChangeText={setInvitationMessage}
                  placeholder={
                    isUrdu
                      ? 'مثلاً: براہ کرم ربیع سیزن میں کھیت نمبر 1 کی ہفتہ وار اسکیننگ کریں۔'
                      : 'e.g. Please monitor Plot 1 and record weekly canopy scans.'
                  }
                  placeholderTextColor="#94A3B8"
                  multiline
                  numberOfLines={3}
                  maxLength={300}
                />

                {/* Consent Reminder */}
                <View style={styles.consentNotice}>
                  <Ionicons name="lock-closed-outline" size={15} color="#15803D" />
                  <Text style={styles.consentNoticeText}>
                    {isUrdu
                      ? 'یہ ملازم خودکار طور پر شامل نہیں ہوگا — پہلے انہیں اپنی ایپ میں دعوت قبول کرنی ہوگی۔'
                      : 'The employee will not be added automatically — they must accept this invitation in their app first.'}
                  </Text>
                </View>

                {/* Progressive Submit Button */}
                <TouchableOpacity
                  style={[
                    styles.submitBtn,
                    submitStatus === 'success' && { backgroundColor: '#15803D' },
                    (submitStatus !== 'idle' || Boolean(lookupResult?.is_self)) && { opacity: 0.75 },
                  ]}
                  disabled={submitStatus !== 'idle' || Boolean(lookupResult?.is_self)}
                  onPress={handleSendInvitation}>
                  {submitStatus === 'sending' ? (
                    <>
                      <ActivityIndicator size="small" color="#FFFFFF" />
                      <Text style={styles.submitBtnText}>
                        {isUrdu ? 'دعوت بھیجی جا رہی ہے...' : 'Sending invitation...'}
                      </Text>
                    </>
                  ) : submitStatus === 'success' ? (
                    <>
                      <Ionicons name="checkmark-circle" size={20} color="#FFFFFF" />
                      <Text style={styles.submitBtnText}>
                        {isUrdu ? 'دعوت نامہ بھیج دیا گیا!' : 'Invitation sent!'}
                      </Text>
                    </>
                  ) : (
                    <>
                      <Ionicons name="paper-plane" size={18} color="#FFFFFF" />
                      <Text style={styles.submitBtnText}>
                        {isUrdu ? 'دعوت نامہ بھیجیں' : 'Send Team Invitation'}
                      </Text>
                    </>
                  )}
                </TouchableOpacity>
              </ScrollView>
            </KeyboardAvoidingView>
          </SafeAreaView>
        </Modal>

        {/* ─── ASSIGN FIELDS DIALOG MODAL ─── */}
        <Modal
          visible={!!assigningEmp}
          animationType="fade"
          transparent={true}
          statusBarTranslucent
          onRequestClose={() => setAssigningEmp(null)}>
          <View style={styles.backdrop}>
            <View style={styles.dialogBox}>
              <View style={styles.dialogHeader}>
                <Text style={styles.dialogTitle}>{isUrdu ? 'کھیت تفویض کریں' : 'Assign Fields'}</Text>
                <TouchableOpacity onPress={() => setAssigningEmp(null)}>
                  <Ionicons name="close-circle" size={24} color="#94A3B8" />
                </TouchableOpacity>
              </View>

              <Text style={styles.dialogSubTitle}>{assigningEmp?.employee_name}</Text>

              <TouchableOpacity
                style={styles.accessAllToggleRow}
                onPress={() => setAssignAll(!assignAll)}>
                <Ionicons
                  name={assignAll ? 'checkbox' : 'square-outline'}
                  size={20}
                  color={assignAll ? '#16A34A' : '#94A3B8'}
                />
                <Text style={styles.accessAllToggleText}>
                  {isUrdu ? 'تمام کھیتوں تک رسائی دیں' : 'Assign All Fields'}
                </Text>
              </TouchableOpacity>

              {!assignAll && (
                <ScrollView style={{ maxHeight: 220, marginVertical: 8 }}>
                  {ownFields.map((f) => {
                    const isSelected = assignFieldIds.includes(f.id);
                    return (
                      <TouchableOpacity
                        key={f.id}
                        style={[styles.fieldCheckboxRow, isSelected && styles.fieldCheckboxRowActive]}
                        onPress={() => toggleAssignFieldSelect(f.id)}>
                        <Ionicons
                          name={isSelected ? 'checkbox' : 'square-outline'}
                          size={20}
                          color={isSelected ? '#16A34A' : '#94A3B8'}
                        />
                        <Text style={[styles.fieldCheckboxName, { marginLeft: 10 }]}>
                          {f.displayName || f.code} ({f.areaAcres} ac)
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              )}

              <TouchableOpacity
                style={[styles.saveAssignBtn, assignMutation.isPending && { opacity: 0.7 }]}
                disabled={assignMutation.isPending}
                onPress={handleSaveAssignments}>
                {assignMutation.isPending ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.saveAssignBtnText}>
                    {isUrdu ? 'محفوظ کریں' : 'Save Assignments'}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  modalFullContainer: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  closeBtn: {
    padding: 7,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
  },
  headerTitleWrap: {
    flex: 1,
    marginLeft: 12,
  },
  headerTitle: {
    fontSize: 16,
    fontFamily: FontFamily.bold,
    color: '#0F172A',
  },
  headerSubtitle: {
    fontSize: 11,
    fontFamily: FontFamily.regular,
    color: '#64748B',
    marginTop: 2,
  },
  addBtnTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#16A34A',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
  },
  addBtnTopText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontFamily: FontFamily.bold,
  },
  tabBarWrap: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  tabBtnActive: {
    backgroundColor: '#F0FDF4',
    borderColor: '#16A34A',
  },
  tabBtnText: {
    fontSize: 12.5,
    fontFamily: FontFamily.semiBold,
    color: '#64748B',
  },
  tabBtnTextActive: {
    color: '#15803D',
    fontFamily: FontFamily.bold,
  },
  tabCountBadge: {
    backgroundColor: '#E2E8F0',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 10,
  },
  tabCountBadgeActive: {
    backgroundColor: '#DCFCE7',
  },
  tabCountText: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
    color: '#475569',
  },
  tabCountTextActive: {
    color: '#15803D',
  },
  pendingAlertBadge: {
    backgroundColor: '#EF4444',
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
  },
  pendingAlertBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontFamily: FontFamily.bold,
  },
  bodyScroll: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  bodyContent: {
    padding: 16,
    paddingBottom: 44,
  },
  summaryStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 12,
    ...CardStyle,
  },
  summaryTile: {
    flex: 1,
    alignItems: 'center',
  },
  summaryNum: {
    fontSize: 18,
    fontFamily: FontFamily.extraBold,
  },
  summaryLbl: {
    fontSize: 11,
    fontFamily: FontFamily.medium,
    color: '#64748B',
    marginTop: 2,
  },
  summaryDivider: {
    width: 1,
    height: 28,
    backgroundColor: '#E2E8F0',
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    borderRadius: 12,
    padding: 11,
    marginBottom: 14,
  },
  infoBannerText: {
    flex: 1,
    fontSize: 11.5,
    lineHeight: 16,
    fontFamily: FontFamily.medium,
    color: '#0369A1',
  },
  groupSection: {
    marginBottom: 14,
  },
  groupHeader: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
    color: '#475569',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 8,
    marginLeft: 2,
  },
  centerLoading: {
    paddingVertical: 60,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  loadingText: {
    fontSize: 13,
    fontFamily: FontFamily.medium,
    color: '#64748B',
  },
  emptyBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginTop: 12,
    ...CardStyle,
  },
  emptyTitle: {
    fontSize: 16,
    fontFamily: FontFamily.bold,
    color: '#0F172A',
    marginTop: 12,
    textAlign: 'center',
  },
  emptyDesc: {
    fontSize: 13,
    lineHeight: 19,
    fontFamily: FontFamily.regular,
    color: '#64748B',
    textAlign: 'center',
    marginVertical: 10,
  },
  emptyActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: '#16A34A',
    paddingVertical: 11,
    paddingHorizontal: 20,
    borderRadius: 12,
    marginTop: 8,
  },
  emptyActionBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontFamily: FontFamily.bold,
  },
  employeeCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 15,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...CardStyle,
  },
  incomingInviteCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1.5,
    borderColor: '#86EFAC',
    ...CardStyle,
  },
  employeeCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  inviteTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 16,
    fontFamily: FontFamily.bold,
    color: '#16A34A',
  },
  managerAvatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#16A34A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  managerAvatarText: {
    fontSize: 18,
    fontFamily: FontFamily.extraBold,
    color: '#FFFFFF',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  empName: {
    fontSize: 15,
    fontFamily: FontFamily.bold,
    color: '#0F172A',
    flexShrink: 1,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  empPhone: {
    fontSize: 12,
    fontFamily: FontFamily.medium,
    color: '#64748B',
  },
  metaDot: {
    color: '#94A3B8',
    fontSize: 12,
  },
  roleInlineText: {
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
    color: '#334155',
  },
  accountHintText: {
    fontSize: 11,
    fontFamily: FontFamily.medium,
    color: '#64748B',
    marginTop: 3,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  statusPillActive: {
    backgroundColor: '#DCFCE7',
  },
  statusPillPending: {
    backgroundColor: '#FEF3C7',
  },
  statusPillRejected: {
    backgroundColor: '#FEE2E2',
  },
  statusPillText: {
    fontSize: 10.5,
    fontFamily: FontFamily.bold,
  },
  noteBubble: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    marginTop: 10,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  noteBubbleText: {
    flex: 1,
    fontSize: 12,
    fontStyle: 'italic',
    fontFamily: FontFamily.regular,
    color: '#475569',
  },
  inviteManagerName: {
    fontSize: 15.5,
    fontFamily: FontFamily.bold,
    color: '#0F172A',
  },
  inviteManagerMeta: {
    fontSize: 12,
    fontFamily: FontFamily.medium,
    color: '#64748B',
    marginTop: 2,
  },
  inviteDateChip: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  inviteDateText: {
    fontSize: 11,
    fontFamily: FontFamily.semiBold,
    color: '#64748B',
  },
  inviteRoleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 12,
    backgroundColor: '#F0FDF4',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
  },
  inviteRoleLabel: {
    fontSize: 12.5,
    fontFamily: FontFamily.medium,
    color: '#15803D',
  },
  inviteDecisionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  rejectBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 11,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: '#FECACA',
    backgroundColor: '#FEF2F2',
  },
  rejectBtnText: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
    color: '#DC2626',
  },
  acceptBtn: {
    flex: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 11,
    backgroundColor: '#16A34A',
    ...PrimaryButtonShadow,
  },
  acceptBtnText: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
    color: '#FFFFFF',
  },
  assignedFieldsBox: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  assignedLabel: {
    fontSize: 11,
    fontFamily: FontFamily.medium,
    color: '#64748B',
    marginBottom: 6,
  },
  allFieldsBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F0FDF4',
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 8,
    alignSelf: 'flex-start',
  },
  allFieldsBadgeText: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
    color: '#16A34A',
  },
  fieldsPillsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  fieldPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F1F5F9',
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 6,
  },
  fieldPillText: {
    fontSize: 11,
    fontFamily: FontFamily.medium,
    color: '#334155',
  },
  noFieldsText: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    color: '#94A3B8',
  },
  cardActionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
    paddingTop: 9,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  assignFieldsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: '#F0FDF4',
  },
  assignFieldsBtnText: {
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
    color: '#16A34A',
  },
  deleteEmpBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: '#FEF2F2',
  },
  deleteEmpBtnText: {
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
    color: '#EF4444',
  },
  joinedDateText: {
    fontSize: 11.5,
    fontFamily: FontFamily.medium,
    color: '#64748B',
  },
  // ─── Invite Form Styles ───
  stepTitle: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
    color: '#0F172A',
    marginTop: 14,
    marginBottom: 6,
  },
  phoneInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  lookupBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 13,
    height: 44,
    borderRadius: 10,
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#86EFAC',
  },
  lookupBtnText: {
    fontSize: 12.5,
    fontFamily: FontFamily.bold,
    color: '#16A34A',
  },
  lookupCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 11,
    borderRadius: 11,
    marginTop: 8,
    borderWidth: 1,
  },
  lookupCardFound: {
    backgroundColor: '#F0FDF4',
    borderColor: '#86EFAC',
  },
  lookupCardNotFound: {
    backgroundColor: '#F0F9FF',
    borderColor: '#BAE6FD',
  },
  lookupCardTitle: {
    fontSize: 12.5,
    fontFamily: FontFamily.bold,
  },
  lookupCardSub: {
    fontSize: 11.5,
    fontFamily: FontFamily.regular,
    color: '#475569',
    marginTop: 2,
    lineHeight: 16,
  },
  textInput: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    backgroundColor: '#FFFFFF',
    color: '#0F172A',
    fontFamily: FontFamily.regular,
  },
  textInputError: {
    borderColor: '#EF4444',
    backgroundColor: '#FEF2F2',
  },
  textArea: {
    minHeight: 74,
    textAlignVertical: 'top',
  },
  errorHint: {
    color: '#EF4444',
    fontSize: 11.5,
    fontFamily: FontFamily.medium,
    marginTop: 4,
  },
  roleGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
  },
  roleCardOption: {
    width: '48.5%',
    padding: 11,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  roleCardOptionActive: {
    backgroundColor: '#F0FDF4',
    borderColor: '#16A34A',
    borderWidth: 1.5,
  },
  roleCardTitle: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
    color: '#0F172A',
    marginTop: 5,
  },
  roleCardTitleActive: {
    color: '#15803D',
  },
  roleCardDesc: {
    fontSize: 11,
    fontFamily: FontFamily.regular,
    color: '#64748B',
    marginTop: 2,
  },
  accessAllToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginVertical: 6,
    padding: 11,
    borderRadius: 11,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  accessAllToggleRowActive: {
    backgroundColor: '#F0FDF4',
    borderColor: '#16A34A',
  },
  accessAllToggleText: {
    fontSize: 13,
    fontFamily: FontFamily.semiBold,
    color: '#0F172A',
  },
  accessAllToggleSub: {
    fontSize: 11,
    fontFamily: FontFamily.regular,
    color: '#64748B',
    marginTop: 1,
  },
  noFieldsNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: '#F1F5F9',
    padding: 11,
    borderRadius: 10,
  },
  noFieldsNoticeText: {
    flex: 1,
    fontSize: 12,
    fontFamily: FontFamily.regular,
    color: '#475569',
    lineHeight: 17,
  },
  fieldCheckboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 6,
  },
  fieldCheckboxRowActive: {
    borderColor: '#16A34A',
    backgroundColor: '#F0FDF4',
  },
  fieldCheckboxName: {
    fontSize: 13,
    fontFamily: FontFamily.semiBold,
    color: '#0F172A',
  },
  fieldCheckboxMeta: {
    fontSize: 11,
    fontFamily: FontFamily.regular,
    color: '#64748B',
  },
  consentNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginTop: 14,
    padding: 11,
    borderRadius: 11,
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#BBF7D0',
  },
  consentNoticeText: {
    flex: 1,
    fontSize: 11.5,
    lineHeight: 16,
    fontFamily: FontFamily.medium,
    color: '#15803D',
  },
  submitBtn: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#16A34A',
    paddingVertical: 15,
    borderRadius: 14,
    marginTop: 18,
    ...PrimaryButtonShadow,
  },
  submitBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontFamily: FontFamily.bold,
  },
  backdrop: {
    flex: 1,
    backgroundColor: '#00000088',
    justifyContent: 'center',
    padding: 20,
  },
  dialogBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 20,
    ...CardStyle,
  },
  dialogHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  dialogTitle: {
    fontSize: 17,
    fontFamily: FontFamily.bold,
    color: '#0F172A',
  },
  dialogSubTitle: {
    fontSize: 13,
    fontFamily: FontFamily.semiBold,
    color: '#16A34A',
    marginBottom: 10,
  },
  saveAssignBtn: {
    backgroundColor: '#16A34A',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 14,
  },
  saveAssignBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontFamily: FontFamily.bold,
  },
});
