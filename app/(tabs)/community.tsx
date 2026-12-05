import React, { useState, useEffect, useMemo } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  TextInput,
  ActivityIndicator,
  Modal,
  Image,
  Alert,
  Platform,
  KeyboardAvoidingView,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';
import { Colors, FontFamily, Spacing, Radius, CardStyle, PrimaryButtonShadow, MetricNumberStyle } from '@/constants/theme';
import { useApp } from '@/context/app-context';
import {
  useCommunityPostsQuery,
  useCreatePostMutation,
  useToggleLikeMutation,
  usePostCommentsQuery,
  useAddCommentMutation,
  useFarmerConnectionsQuery,
  useIncomingConnectionRequestsQuery,
  useConnectFarmerMutation,
  useAcceptConnectionMutation,
  useRejectConnectionMutation,
  useDisconnectFarmerMutation,
  useConversationsQuery,
  useConversationMessagesQuery,
  useSendMessageMutation,
  useStartConversationMutation,
} from '@/hooks/use-community';
import { useQueryClient } from '@tanstack/react-query';
import { CommunityPostDTO, PublicUserProfileDTO, UserConnectionDTO, api } from '@/services/api-client';
import { SHOWCASE_QUERY_KEYS } from '@/hooks/use-showcase';
import { UserProfileModal } from '@/components/user-profile-modal';
import BestPracticeShowcaseScreen from './showcase';

const POST_CATEGORIES = [
  { key: 'all', labelEn: 'All Topics', labelUr: 'تمام موضوعات' },
  { key: 'agronomy_tips', labelEn: 'Agronomy Tips', labelUr: 'زرعی رہنمائی' },
  { key: 'disease_alert', labelEn: 'Disease Alerts', labelUr: 'بیماریوں کے انتباہ' },
  { key: 'machinery', labelEn: 'Machinery & Tools', labelUr: 'مشینری و آلات' },
  { key: 'market_prices', labelEn: 'Grain Prices', labelUr: 'مارکیٹ ریٹس' },
];

const FARMER_QUICK_FILTERS = [
  { labelEn: 'Faisalabad', labelUr: 'فیصل آباد', query: 'Faisalabad' },
  { labelEn: 'Lahore', labelUr: 'لاہور', query: 'Lahore' },
  { labelEn: 'Multan', labelUr: 'ملتان', query: 'Multan' },
  { labelEn: 'Sahiwal', labelUr: 'ساہیوال', query: 'Sahiwal' },
  { labelEn: 'Sargodha', labelUr: 'سرگودھا', query: 'Sargodha' },
];

export default function CommunityScreen() {
  const params = useLocalSearchParams<{ conversationId?: string; recipientName?: string; recipientId?: string; subTab?: string }>();
  const { language, t } = useApp();
  const isUrdu = language === 'ur';

  const queryClient = useQueryClient();
  const [activeSubTab, setActiveSubTab] = useState<'feed' | 'network' | 'messages' | 'showcase'>('feed');

  // Prefetch Proven Yield showcase in background so switching to the tab is instantaneous
  useEffect(() => {
    queryClient.prefetchQuery({
      queryKey: SHOWCASE_QUERY_KEYS.all,
      queryFn: () => api.getShowcasePosts(),
      staleTime: 1000 * 60 * 10,
    });
  }, [queryClient]);
  const [selectedCategory, setSelectedCategory] = useState('all');

  // Create post modal state
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState('agronomy_tips');
  const [newContent, setNewContent] = useState('');
  const [newImageUrl, setNewImageUrl] = useState('');
  const [postStatus, setPostStatus] = useState<'idle' | 'sending' | 'success'>('idle');

  // Expanded post comments ID
  const [expandedPostId, setExpandedPostId] = useState<string | null>(null);
  const [commentText, setCommentText] = useState('');

  // Selected User Profile Modal state
  const [selectedProfileUserId, setSelectedProfileUserId] = useState<string | null>(null);
  const [selectedProfileInitialData, setSelectedProfileInitialData] = useState<Partial<PublicUserProfileDTO> | undefined>(undefined);

  // Active Direct Chat state
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [activeChatRecipientName, setActiveChatRecipientName] = useState<string>('');
  const [activeChatRecipientUserId, setActiveChatRecipientUserId] = useState<string | null>(null);
  const [chatMessageText, setChatMessageText] = useState('');

  // Farmers Network Search & Pagination state
  const [farmerSearchQuery, setFarmerSearchQuery] = useState('');
  const [farmerPage, setFarmerPage] = useState(1);

  // Auto-open chat if navigated with route params
  useEffect(() => {
    if (params.conversationId) {
      setActiveConversationId(params.conversationId);
      if (params.recipientName) {
        setActiveChatRecipientName(params.recipientName);
      }
      if (params.recipientId) {
        setActiveChatRecipientUserId(params.recipientId);
      }
      setActiveSubTab('messages');
    } else if (params.subTab === 'messages') {
      setActiveSubTab('messages');
    } else if (params.subTab === 'showcase') {
      setActiveSubTab('showcase');
    }
  }, [params.conversationId, params.recipientName, params.recipientId, params.subTab]);

  // TanStack Queries & Mutations
  const postsQuery = useCommunityPostsQuery(selectedCategory);
  const createPostMutation = useCreatePostMutation();
  const toggleLikeMutation = useToggleLikeMutation();
  const commentsQuery = usePostCommentsQuery(expandedPostId || '');
  const addCommentMutation = useAddCommentMutation();

  const farmersQuery = useFarmerConnectionsQuery({
    search: farmerSearchQuery,
    page: farmerPage,
    limit: 6,
  });
  const incomingRequestsQuery = useIncomingConnectionRequestsQuery();
  const incomingRequests = incomingRequestsQuery.data || [];
  const connectMutation = useConnectFarmerMutation();
  const acceptMutation = useAcceptConnectionMutation();
  const rejectMutation = useRejectConnectionMutation();
  const disconnectMutation = useDisconnectFarmerMutation();

  // Defensive normalization of farmers data (handles both array and paginated DTO gracefully)
  const rawFarmers = farmersQuery.data;
  const isArrayFarmers = Array.isArray(rawFarmers);

  const allFarmersList: UserConnectionDTO[] = useMemo(() => {
    if (Array.isArray(rawFarmers)) {
      return rawFarmers as UserConnectionDTO[];
    }
    if (rawFarmers && Array.isArray((rawFarmers as any).items)) {
      return (rawFarmers as any).items as UserConnectionDTO[];
    }
    return [];
  }, [rawFarmers]);

  const filteredFarmers = useMemo(() => {
    if (isArrayFarmers && farmerSearchQuery.trim()) {
      const q = farmerSearchQuery.trim().toLowerCase();
      return allFarmersList.filter(
        (f) =>
          f.full_name?.toLowerCase().includes(q) ||
          f.district?.toLowerCase().includes(q) ||
          f.role?.toLowerCase().includes(q)
      );
    }
    return allFarmersList;
  }, [isArrayFarmers, allFarmersList, farmerSearchQuery]);

  const totalFarmersCount = useMemo(() => {
    if (isArrayFarmers) return filteredFarmers.length;
    if (rawFarmers && typeof (rawFarmers as any).total === 'number') {
      return (rawFarmers as any).total;
    }
    return allFarmersList.length;
  }, [rawFarmers, isArrayFarmers, filteredFarmers.length, allFarmersList.length]);

  const totalFarmerPages = useMemo(() => {
    if (isArrayFarmers) {
      return Math.max(1, Math.ceil(filteredFarmers.length / 6));
    }
    if (rawFarmers && typeof (rawFarmers as any).total_pages === 'number') {
      return Math.max(1, (rawFarmers as any).total_pages);
    }
    return 1;
  }, [rawFarmers, isArrayFarmers, filteredFarmers.length]);

  const displayFarmers = useMemo(() => {
    if (isArrayFarmers) {
      const start = (farmerPage - 1) * 6;
      return filteredFarmers.slice(start, start + 6);
    }
    return allFarmersList;
  }, [isArrayFarmers, filteredFarmers, farmerPage, allFarmersList]);

  const conversationsQuery = useConversationsQuery();
  const messagesQuery = useConversationMessagesQuery(activeConversationId);
  const sendMessageMutation = useSendMessageMutation();
  const startConversationMutation = useStartConversationMutation();

  const handleCreatePost = async () => {
    if (!newTitle.trim()) {
      Alert.alert(isUrdu ? 'عنوان درکار ہے' : 'Title Required', isUrdu ? 'پوسٹ کا عنوان درج کریں۔' : 'Please enter post title.');
      return;
    }
    if (!newContent.trim()) {
      Alert.alert(isUrdu ? 'تفصیل درکار ہے' : 'Content Required', isUrdu ? 'پوسٹ کی تفصیل درج کریں۔' : 'Please enter post description.');
      return;
    }

    setPostStatus('sending');
    try {
      await createPostMutation.mutateAsync({
        title: newTitle.trim(),
        category: newCategory,
        content: newContent.trim(),
        image_url: newImageUrl.trim() || undefined,
      });
      setPostStatus('success');
      setTimeout(() => {
        setPostStatus('idle');
        setIsCreateModalOpen(false);
        setNewTitle('');
        setNewContent('');
        setNewImageUrl('');
      }, 800);
    } catch (err: any) {
      setPostStatus('idle');
      Alert.alert(isUrdu ? 'خرابی' : 'Error', err?.message || 'Failed to publish post.');
    }
  };

  const handleSendComment = async (postId: string) => {
    if (!commentText.trim()) return;
    try {
      await addCommentMutation.mutateAsync({
        postId,
        content: commentText.trim(),
      });
      setCommentText('');
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to submit comment');
    }
  };

  const handleSendMessage = async () => {
    if (!activeConversationId || !chatMessageText.trim()) return;
    const textToSend = chatMessageText.trim();
    setChatMessageText('');
    try {
      await sendMessageMutation.mutateAsync({
        conversationId: activeConversationId,
        content: textToSend,
      });
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to send message');
    }
  };

  const handleStartChatWithUser = async (userId: string, userName: string) => {
    try {
      const conv = await startConversationMutation.mutateAsync({
        recipientId: userId,
        content: 'Hi! Let\'s connect about wheat farming.',
      });
      setActiveConversationId(conv.conversation_id);
      setActiveChatRecipientName(userName);
      setActiveChatRecipientUserId(userId);
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Unable to open chat');
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {/* Top Header */}
      <View style={styles.topHeader}>
        <View>
          <Text style={styles.headerTitle}>{isUrdu ? 'کسان کمیونٹی ہب' : 'Farmers Community'}</Text>
          <Text style={styles.headerSubtitle}>
            {isUrdu ? 'پنجاب کے کسان بھائیوں سے تبادلہ خیال اور رابطہ' : 'Connect, discuss, and share verified crop wisdom'}
          </Text>
        </View>

        {activeSubTab === 'feed' && (
          <TouchableOpacity
            style={styles.createPostBtn}
            onPress={() => setIsCreateModalOpen(true)}>
            <Ionicons name="add" size={20} color="#FFFFFF" />
            <Text style={styles.createPostBtnText}>{isUrdu ? 'نئی پوسٹ' : 'Post'}</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Segmented Sub Tabs */}
      <View style={styles.subTabsRow}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ flexGrow: 1, flexDirection: 'row' }}>
          <TouchableOpacity
            style={[styles.subTabItem, activeSubTab === 'feed' && styles.subTabItemActive]}
            onPress={() => setActiveSubTab('feed')}>
            <MaterialCommunityIcons
              name="newspaper-variant-outline"
              size={17}
              color={activeSubTab === 'feed' ? '#16A34A' : '#64748B'}
            />
            <Text style={[styles.subTabText, activeSubTab === 'feed' && styles.subTabTextActive]}>
              {isUrdu ? 'فیڈ' : 'Feed'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.subTabItem, activeSubTab === 'network' && styles.subTabItemActive]}
            onPress={() => setActiveSubTab('network')}>
            <MaterialCommunityIcons
              name="account-group-outline"
              size={17}
              color={activeSubTab === 'network' ? '#16A34A' : '#64748B'}
            />
            <Text style={[styles.subTabText, activeSubTab === 'network' && styles.subTabTextActive]}>
              {isUrdu ? 'صارفین' : 'Users'}
            </Text>
            {incomingRequests.length > 0 && (
              <View style={styles.reqTabBadge}>
                <Text style={styles.reqTabBadgeText}>{incomingRequests.length}</Text>
              </View>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.subTabItem, activeSubTab === 'messages' && styles.subTabItemActive]}
            onPress={() => setActiveSubTab('messages')}>
            <MaterialCommunityIcons
              name="chat-processing-outline"
              size={17}
              color={activeSubTab === 'messages' ? '#16A34A' : '#64748B'}
            />
            <Text style={[styles.subTabText, activeSubTab === 'messages' && styles.subTabTextActive]}>
              {isUrdu ? 'پیغامات' : 'Messages'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.subTabItem, activeSubTab === 'showcase' && styles.subTabItemActive]}
            onPress={() => setActiveSubTab('showcase')}>
            <Ionicons
              name="trophy-outline"
              size={16}
              color={activeSubTab === 'showcase' ? '#16A34A' : '#64748B'}
            />
            <Text style={[styles.subTabText, activeSubTab === 'showcase' && styles.subTabTextActive]}>
              {isUrdu ? 'پیداوار' : 'Proven Yield'}
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </View>

      {/* SUB-TAB 1: FEED */}
      {activeSubTab === 'feed' && (
        <View style={{ flex: 1 }}>
          {/* Category Horizontal Filter */}
          <View style={styles.categoriesBar}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoriesScroll}>
              {POST_CATEGORIES.map((cat) => {
                const isSelected = selectedCategory === cat.key;
                return (
                  <TouchableOpacity
                    key={cat.key}
                    style={[styles.categoryPill, isSelected && styles.categoryPillActive]}
                    onPress={() => setSelectedCategory(cat.key)}>
                    <Text style={[styles.categoryPillText, isSelected && styles.categoryPillTextActive]}>
                      {isUrdu ? cat.labelUr : cat.labelEn}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          {/* Posts List */}
          <ScrollView style={styles.feedScroll} contentContainerStyle={[styles.feedContent, { paddingBottom: 92 }]}>
            {postsQuery.isLoading ? (
              <View style={styles.centerLoading}>
                <ActivityIndicator size="large" color="#16A34A" />
                <Text style={styles.loadingText}>{isUrdu ? 'پوسٹس لوڈ ہو رہی ہیں...' : 'Loading community posts...'}</Text>
              </View>
            ) : postsQuery.data?.length === 0 ? (
              <View style={styles.emptyFeedBox}>
                <View style={styles.emptyIconBadge}>
                  <MaterialCommunityIcons name="newspaper-plus" size={32} color="#16A34A" />
                </View>
                <Text style={styles.emptyFeedTitle}>
                  {isUrdu ? 'پہلا مشورہ شیئر کریں' : 'Start the Conversation'}
                </Text>
                <Text style={styles.emptyFeedText}>
                  {isUrdu ? 'اس زمرے میں کوئی پوسٹ موجود نہیں۔ پہلی پوسٹ آپ کریں!' : 'No posts in this category yet. Share a field update or ask local growers!'}
                </Text>
                <TouchableOpacity
                  style={styles.emptyActionCta}
                  activeOpacity={0.85}
                  onPress={() => setIsCreateModalOpen(true)}>
                  <Ionicons name="add-circle-outline" size={18} color="#FFFFFF" />
                  <Text style={styles.emptyActionCtaText}>
                    {isUrdu ? '+ پہلی پوسٹ بنائیں' : '+ Share First Post'}
                  </Text>
                </TouchableOpacity>
              </View>
            ) : (
              postsQuery.data?.map((post) => (
                <View key={post.post_id} style={styles.postCard}>
                  {/* Author Header */}
                  <TouchableOpacity
                    style={styles.postAuthorRow}
                    activeOpacity={0.8}
                    onPress={() => {
                      setSelectedProfileUserId(post.user_id);
                      setSelectedProfileInitialData({
                        full_name: post.author_name,
                        district: post.author_district,
                      });
                    }}>
                    <View style={styles.authorAvatar}>
                      <Text style={styles.avatarInitials}>{post.author_name.charAt(0)}</Text>
                    </View>
                    <View style={{ flex: 1, marginLeft: 10 }}>
                      <Text style={styles.authorName}>{post.author_name}</Text>
                      <Text style={styles.authorDistrict}>📍 {post.author_district}</Text>
                    </View>
                    <View style={styles.categoryBadge}>
                      <Text style={styles.categoryBadgeText}>{post.category.replace('_', ' ')}</Text>
                    </View>
                  </TouchableOpacity>

                  {/* Post Title & Content */}
                  <Text style={styles.postTitle}>{post.title}</Text>
                  <Text style={styles.postContentText}>{post.content}</Text>

                  {/* Optional Image */}
                  {post.image_url ? (
                    <Image source={{ uri: post.image_url }} style={styles.postImage} resizeMode="cover" />
                  ) : null}

                  {/* Actions / Engagement Bar */}
                  <View style={styles.engagementRow}>
                    <TouchableOpacity
                      style={styles.engagementBtn}
                      onPress={() => toggleLikeMutation.mutate(post.post_id)}>
                      <Ionicons
                        name={post.is_liked_by_me ? 'heart' : 'heart-outline'}
                        size={20}
                        color={post.is_liked_by_me ? '#EF4444' : '#64748B'}
                      />
                      <Text style={[styles.engagementText, post.is_liked_by_me && { color: '#EF4444' }]}>
                        {post.likes_count}
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.engagementBtn}
                      onPress={() => setExpandedPostId(expandedPostId === post.post_id ? null : post.post_id)}>
                      <Ionicons name="chatbubble-outline" size={19} color="#64748B" />
                      <Text style={styles.engagementText}>{post.comments_count} {isUrdu ? 'رائے' : 'Comments'}</Text>
                    </TouchableOpacity>
                  </View>

                  {/* Accordion Comments Section */}
                  {expandedPostId === post.post_id && (
                    <View style={styles.commentsContainer}>
                      {commentsQuery.isLoading ? (
                        <ActivityIndicator size="small" color="#16A34A" />
                      ) : commentsQuery.isError ? (
                        <TouchableOpacity onPress={() => commentsQuery.refetch()} style={styles.singleComment}>
                          <Text style={[styles.commentContent, { color: '#EF4444' }]}>
                            {isUrdu ? 'تبصرے لوڈ نہیں ہو سکے۔ دوبارہ کوشش کے لیے ٹیپ کریں۔' : 'Could not load comments. Tap to retry.'}
                          </Text>
                        </TouchableOpacity>
                      ) : !commentsQuery.data || commentsQuery.data.length === 0 ? (
                        <Text style={[styles.commentContent, { color: '#64748B', fontStyle: 'italic', paddingVertical: 4 }]}>
                          {isUrdu ? 'ابھی تک کوئی تبصرہ نہیں ہے۔ پہلی رائے دیں!' : 'No comments yet. Be the first to comment!'}
                        </Text>
                      ) : (
                        commentsQuery.data.map((c) => (
                          <TouchableOpacity
                            key={c.comment_id}
                            style={styles.singleComment}
                            activeOpacity={0.7}
                            onPress={() => {
                              setSelectedProfileUserId(c.user_id);
                              setSelectedProfileInitialData({
                                full_name: c.author_name,
                              });
                            }}>
                            <Text style={styles.commentAuthor}>{c.author_name}:</Text>
                            <Text style={styles.commentContent}>{c.content}</Text>
                          </TouchableOpacity>
                        ))
                      )}

                      {/* Add comment input */}
                      <View style={styles.commentInputRow}>
                        <TextInput
                          style={styles.commentInput}
                          value={commentText}
                          onChangeText={setCommentText}
                          placeholder={isUrdu ? 'اپنی رائے لکھیں...' : 'Write a comment...'}
                          placeholderTextColor="#94A3B8"
                        />
                        <TouchableOpacity
                          style={[styles.commentSendBtn, addCommentMutation.isPending && { opacity: 0.6 }]}
                          disabled={addCommentMutation.isPending}
                          onPress={() => handleSendComment(post.post_id)}>
                          {addCommentMutation.isPending ? (
                            <ActivityIndicator size="small" color="#FFFFFF" />
                          ) : (
                            <Ionicons name="send" size={16} color="#FFFFFF" />
                          )}
                        </TouchableOpacity>
                      </View>
                    </View>
                  )}
                </View>
              ))
            )}
          </ScrollView>

          {/* Thumb-Zone Floating + New Post Pill FAB */}
          <TouchableOpacity
            style={styles.feedThumbFab}
            activeOpacity={0.88}
            onPress={() => setIsCreateModalOpen(true)}>
            <Ionicons name="create-outline" size={19} color="#FFFFFF" />
            <Text style={styles.feedThumbFabText}>
              {isUrdu ? '+ نئی پوسٹ' : '+ New Post'}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {/* SUB-TAB 2: USERS NETWORK */}
      {activeSubTab === 'network' && (
        <ScrollView style={styles.feedScroll} contentContainerStyle={styles.feedContent}>
          {/* Incoming Friend/Connection Requests */}
          {incomingRequests.length > 0 && (
            <View style={styles.requestsSection}>
              <View style={styles.requestsHeaderRow}>
                <Ionicons name="person-add-outline" size={16} color="#15803D" />
                <Text style={styles.requestsHeaderTitle}>
                  {isUrdu
                    ? `نئی دوستی کی درخواستیں (${incomingRequests.length})`
                    : `Connection Requests (${incomingRequests.length})`}
                </Text>
              </View>
              {incomingRequests.map((req) => (
                <View key={req.connection_id} style={styles.requestCard}>
                  <TouchableOpacity
                    style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}
                    activeOpacity={0.75}
                    onPress={() => {
                      setSelectedProfileUserId(req.user_id);
                      setSelectedProfileInitialData({
                        full_name: req.full_name,
                        district: req.district,
                        role: req.role,
                      });
                    }}>
                    <View style={styles.farmerAvatar}>
                      <Text style={styles.avatarInitials}>{req.full_name.charAt(0)}</Text>
                    </View>
                    <View style={{ flex: 1, marginLeft: 10 }}>
                      <Text style={styles.farmerName} numberOfLines={1}>{req.full_name}</Text>
                      <Text style={styles.farmerDistrict} numberOfLines={1}>
                        📍 {req.district} · {req.role.toUpperCase()}
                      </Text>
                    </View>
                  </TouchableOpacity>

                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    <TouchableOpacity
                      style={styles.acceptReqBtn}
                      disabled={acceptMutation.isPending}
                      onPress={() => acceptMutation.mutate(req.user_id)}>
                      <Ionicons name="checkmark" size={15} color="#FFFFFF" />
                      <Text style={styles.acceptReqBtnText}>{isUrdu ? 'قبول' : 'Accept'}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.rejectReqBtn}
                      disabled={rejectMutation.isPending}
                      onPress={() => rejectMutation.mutate(req.user_id)}>
                      <Ionicons name="close" size={16} color="#DC2626" />
                    </TouchableOpacity>
                  </View>
                </View>
              ))}
            </View>
          )}

          {/* Users Search Input */}
          <View style={styles.farmerSearchContainer}>
            <Ionicons name="search" size={18} color="#94A3B8" style={{ marginLeft: 12 }} />
            <TextInput
              style={styles.farmerSearchInput}
              placeholder={isUrdu ? 'صارف کا نام، ضلع یا فون نمبر تلاش کریں...' : 'Search users by name, district, or phone...'}
              placeholderTextColor="#94A3B8"
              value={farmerSearchQuery}
              onChangeText={(text) => {
                setFarmerSearchQuery(text);
                setFarmerPage(1);
              }}
            />
            {farmerSearchQuery.length > 0 && (
              <TouchableOpacity
                onPress={() => {
                  setFarmerSearchQuery('');
                  setFarmerPage(1);
                }}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                style={{ padding: 8, marginRight: 6 }}>
                <Ionicons name="close-circle" size={18} color="#94A3B8" />
              </TouchableOpacity>
            )}
          </View>

          {/* Smarter Search: Quick District Chips */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.quickDistrictRow}>
            {FARMER_QUICK_FILTERS.map((df) => {
              const active = farmerSearchQuery.trim().toLowerCase() === df.query.toLowerCase();
              return (
                <TouchableOpacity
                  key={df.query}
                  style={[styles.quickDistrictChip, active && styles.quickDistrictChipActive]}
                  activeOpacity={0.75}
                  onPress={() => {
                    setFarmerSearchQuery(active ? '' : df.query);
                    setFarmerPage(1);
                  }}>
                  <Ionicons name="location-outline" size={12} color={active ? '#15803D' : '#64748B'} />
                  <Text style={[styles.quickDistrictChipText, active && styles.quickDistrictChipTextActive]}>
                    {isUrdu ? df.labelUr : df.labelEn}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {/* Results Summary Bar */}
          {totalFarmersCount > 0 && (
            <View style={styles.resultsSummaryRow}>
              <Text style={styles.resultsCountText}>
                {isUrdu
                  ? `کل ${totalFarmersCount} صارفین دستیاب ہیں`
                  : `Showing ${displayFarmers.length} of ${totalFarmersCount} users`}
              </Text>
              <Text style={styles.resultsPageBadge}>
                {isUrdu
                  ? `صفحہ ${farmerPage} / ${totalFarmerPages}`
                  : `Page ${farmerPage} of ${totalFarmerPages}`}
              </Text>
            </View>
          )}

          {farmersQuery.isLoading ? (
            <View style={styles.centerLoading}>
              <ActivityIndicator size="large" color="#16A34A" />
              <Text style={styles.loadingText}>{isUrdu ? 'صارفین لوڈ ہو رہے ہیں...' : 'Discovering users...'}</Text>
            </View>
          ) : displayFarmers.length === 0 ? (
            <View style={styles.emptyFarmersBox}>
              <MaterialCommunityIcons name="account-search-outline" size={44} color="#94A3B8" />
              <Text style={styles.emptyFarmersText}>
                {isUrdu ? 'کوئی صارف نہیں ملا۔' : `No users matching "${farmerSearchQuery}" found.`}
              </Text>
              {farmerSearchQuery.length > 0 && (
                <TouchableOpacity
                  style={styles.resetSearchBtn}
                  onPress={() => {
                    setFarmerSearchQuery('');
                    setFarmerPage(1);
                  }}>
                  <Text style={styles.resetSearchBtnText}>{isUrdu ? 'فلٹر ختم کریں' : 'Clear Search'}</Text>
                </TouchableOpacity>
              )}
            </View>
          ) : (
            displayFarmers.map((f) => (
              <View key={f.user_id} style={styles.farmerCard}>
                <TouchableOpacity
                  style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}
                  activeOpacity={0.7}
                  onPress={() => {
                    setSelectedProfileUserId(f.user_id);
                    setSelectedProfileInitialData({
                      full_name: f.full_name,
                      district: f.district,
                      role: f.role,
                    });
                  }}>
                  <View style={styles.farmerAvatar}>
                    <Text style={styles.avatarInitials}>{f.full_name.charAt(0)}</Text>
                  </View>
                  <View style={{ flex: 1, marginLeft: 12 }}>
                    <Text style={styles.farmerName}>{f.full_name}</Text>
                    <Text style={styles.farmerDistrict}>📍 {f.district} · {f.role.toUpperCase()}</Text>
                  </View>
                </TouchableOpacity>

                <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                  {f.status === 'pending_received' ? (
                    <>
                      <TouchableOpacity
                        style={styles.acceptReqBtn}
                        onPress={() => acceptMutation.mutate(f.user_id)}>
                        <Ionicons name="checkmark" size={14} color="#FFFFFF" />
                        <Text style={styles.acceptReqBtnText}>{isUrdu ? 'قبول' : 'Accept'}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.rejectReqBtn}
                        onPress={() => rejectMutation.mutate(f.user_id)}>
                        <Ionicons name="close" size={15} color="#DC2626" />
                      </TouchableOpacity>
                    </>
                  ) : f.status === 'pending_sent' || f.status === 'pending' ? (
                    <TouchableOpacity
                      style={styles.pendingSentBtn}
                      onPress={() => {
                        Alert.alert(
                          isUrdu ? 'درخواست منسوخ کریں؟' : 'Cancel Request?',
                          isUrdu
                            ? `کیا آپ ${f.full_name} کو بھیجی گئی رابطہ درخواست منسوخ کرنا چاہتے ہیں؟`
                            : `Cancel your connection request to ${f.full_name}?`,
                          [
                            { text: isUrdu ? 'نہیں' : 'Keep', style: 'cancel' },
                            {
                              text: isUrdu ? 'منسوخ کریں' : 'Cancel Request',
                              style: 'destructive',
                              onPress: () => disconnectMutation.mutate(f.user_id),
                            },
                          ]
                        );
                      }}>
                      <Ionicons name="time-outline" size={14} color="#B45309" />
                      <Text style={styles.pendingSentBtnText}>
                        {isUrdu ? 'بھیج دی گئی' : 'Requested'}
                      </Text>
                    </TouchableOpacity>
                  ) : f.status === 'accepted' ? (
                    <TouchableOpacity
                      style={[styles.connectBtn, styles.connectedBtn]}
                      onPress={() => {
                        setSelectedProfileUserId(f.user_id);
                        setSelectedProfileInitialData({
                          full_name: f.full_name,
                          district: f.district,
                          role: f.role,
                        });
                      }}>
                      <Ionicons name="checkmark" size={14} color="#16A34A" />
                      <Text style={[styles.connectBtnText, styles.connectedBtnText]}>
                        {isUrdu ? 'جڑ گئے' : 'Connected'}
                      </Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      style={styles.connectBtn}
                      onPress={() => connectMutation.mutate(f.user_id)}>
                      <Ionicons name="person-add" size={14} color="#FFFFFF" />
                      <Text style={styles.connectBtnText}>
                        {isUrdu ? 'رابطہ' : 'Connect'}
                      </Text>
                    </TouchableOpacity>
                  )}

                  <TouchableOpacity
                    style={styles.chatShortcutBtn}
                    onPress={() => handleStartChatWithUser(f.user_id, f.full_name)}>
                    <Ionicons name="chatbubble-ellipses" size={16} color="#0F172A" />
                  </TouchableOpacity>
                </View>
              </View>
            ))
          )}

          {/* Pagination Controls */}
          {totalFarmerPages > 1 && (
            <View style={styles.paginationBar}>
              <TouchableOpacity
                disabled={farmerPage <= 1}
                style={[styles.pageBtn, farmerPage <= 1 && styles.pageBtnDisabled]}
                onPress={() => setFarmerPage((prev) => Math.max(1, prev - 1))}
                activeOpacity={0.7}>
                <Ionicons name="chevron-back" size={16} color={farmerPage <= 1 ? '#CBD5E1' : '#0F172A'} />
                <Text style={[styles.pageBtnText, farmerPage <= 1 && styles.pageBtnTextDisabled]}>
                  {isUrdu ? 'پچھلا' : 'Previous'}
                </Text>
              </TouchableOpacity>

              <View style={styles.pageIndicatorPill}>
                <Text style={styles.pageIndicatorText}>
                  {isUrdu
                    ? `صفحہ ${farmerPage} از ${totalFarmerPages}`
                    : `Page ${farmerPage} of ${totalFarmerPages}`}
                </Text>
              </View>

              <TouchableOpacity
                disabled={farmerPage >= totalFarmerPages}
                style={[styles.pageBtn, farmerPage >= totalFarmerPages && styles.pageBtnDisabled]}
                onPress={() => setFarmerPage((prev) => Math.min(totalFarmerPages, prev + 1))}
                activeOpacity={0.7}>
                <Text style={[styles.pageBtnText, farmerPage >= totalFarmerPages && styles.pageBtnTextDisabled]}>
                  {isUrdu ? 'اگلا' : 'Next'}
                </Text>
                <Ionicons name="chevron-forward" size={16} color={farmerPage >= totalFarmerPages ? '#CBD5E1' : '#0F172A'} />
              </TouchableOpacity>
            </View>
          )}
        </ScrollView>
      )}

      {/* SUB-TAB 3: DIRECT MESSAGES */}
      {activeSubTab === 'messages' && (
        <ScrollView style={styles.feedScroll} contentContainerStyle={styles.feedContent}>
          {conversationsQuery.isLoading ? (
            <View style={styles.centerLoading}>
              <ActivityIndicator size="large" color="#16A34A" />
            </View>
          ) : conversationsQuery.data?.length === 0 ? (
            <View style={styles.emptyFeedBox}>
              <View style={styles.emptyIconBadge}>
                <MaterialCommunityIcons name="chat-plus-outline" size={32} color="#16A34A" />
              </View>
              <Text style={styles.emptyFeedTitle}>
                {isUrdu ? 'آپ کا ان باکس تیار ہے' : 'Your Direct Inbox Is Ready'}
              </Text>
              <Text style={styles.emptyFeedText}>
                {isUrdu ? 'ابھی کوئی بات چیت شروع نہیں ہوئی۔ کسانوں سے رابطہ کریں!' : 'Connect with progressive growers in your district or message any Marketplace seller.'}
              </Text>
              <TouchableOpacity
                style={styles.emptyActionCta}
                activeOpacity={0.85}
                onPress={() => setActiveSubTab('network')}>
                <MaterialCommunityIcons name="account-group-outline" size={18} color="#FFFFFF" />
                <Text style={styles.emptyActionCtaText}>
                  {isUrdu ? 'کسان نیٹ ورک دیکھیں' : 'Browse Farmers Network'}
                </Text>
              </TouchableOpacity>
            </View>
          ) : (
            conversationsQuery.data?.map((c) => (
              <TouchableOpacity
                key={c.conversation_id}
                style={styles.conversationItem}
                onPress={() => {
                  setActiveConversationId(c.conversation_id);
                  setActiveChatRecipientName(c.other_user_name);
                  setActiveChatRecipientUserId(c.other_user_id);
                }}>
                <View style={styles.authorAvatar}>
                  <Text style={styles.avatarInitials}>{c.other_user_name.charAt(0)}</Text>
                </View>
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={styles.convName}>{c.other_user_name}</Text>
                    {c.unread_count > 0 ? (
                      <View style={styles.unreadBadge}>
                        <Text style={styles.unreadBadgeText}>{c.unread_count}</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={styles.convLastMessage} numberOfLines={1}>
                    {c.last_message || (isUrdu ? 'کوئی نیا پیغام نہیں' : 'Active conversation')}
                  </Text>
                </View>
              </TouchableOpacity>
            ))
          )}
        </ScrollView>
      )}

      {/* SUB-TAB 4: PROVEN YIELD SHOWCASE */}
      {activeSubTab === 'showcase' && (
        <View style={{ flex: 1 }}>
          <BestPracticeShowcaseScreen embedded />
        </View>
      )}

      {/* Active Chat Conversation Modal */}
      <Modal
        visible={!!activeConversationId}
        animationType="slide"
        transparent={false}
        statusBarTranslucent
        onRequestClose={() => setActiveConversationId(null)}>
        <SafeAreaView style={styles.chatModalContainer} edges={['top', 'bottom']}>
          {/* Chat Header */}
          <View style={styles.chatHeader}>
            <TouchableOpacity onPress={() => setActiveConversationId(null)} style={styles.backBtn}>
              <Ionicons name="arrow-back" size={24} color="#0F172A" />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.chatHeaderProfileTouch}
              activeOpacity={0.7}
              onPress={() => {
                const targetId =
                  activeChatRecipientUserId ||
                  conversationsQuery.data?.find((c) => c.conversation_id === activeConversationId)?.other_user_id;
                if (targetId) {
                  setSelectedProfileUserId(targetId);
                  setSelectedProfileInitialData({
                    full_name: activeChatRecipientName,
                  });
                }
              }}>
              <View style={styles.chatHeaderAvatar}>
                <Text style={styles.avatarInitials}>{activeChatRecipientName.charAt(0) || 'F'}</Text>
              </View>
              <View style={{ flex: 1, marginLeft: 10 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <Text style={styles.chatHeaderName}>{activeChatRecipientName}</Text>
                  <Ionicons name="information-circle-outline" size={16} color="#16A34A" />
                </View>
                <Text style={styles.chatHeaderStatus}>
                  {isUrdu ? 'آن لائن · پروفائل دیکھنے کے لیے دبائیں' : 'Online · Tap to view profile'}
                </Text>
              </View>
            </TouchableOpacity>
          </View>

          {/* Messages Bubble History */}
          <ScrollView style={styles.chatMessagesScroll} contentContainerStyle={styles.chatMessagesContent}>
            {messagesQuery.isLoading ? (
              <ActivityIndicator size="small" color="#16A34A" />
            ) : (
              messagesQuery.data?.map((msg) => {
                const isMe = msg.sender_name !== activeChatRecipientName;
                return (
                  <View
                    key={msg.message_id}
                    style={[styles.messageBubbleWrap, isMe ? styles.myBubbleWrap : styles.otherBubbleWrap]}>
                    <View style={[styles.messageBubble, isMe ? styles.myBubble : styles.otherBubble]}>
                      <Text style={[styles.messageText, isMe ? styles.myMessageText : styles.otherMessageText]}>
                        {msg.content}
                      </Text>
                    </View>
                  </View>
                );
              })
            )}
          </ScrollView>

          {/* Chat Input Bar */}
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            keyboardVerticalOffset={Platform.OS === 'ios' ? 10 : 0}>
            <View style={styles.chatInputBar}>
              <TextInput
                style={styles.chatInput}
                value={chatMessageText}
                onChangeText={setChatMessageText}
                placeholder={isUrdu ? 'پیغام لکھیں...' : 'Type a message...'}
                placeholderTextColor="#94A3B8"
              />
              <TouchableOpacity style={styles.chatSendBtn} activeOpacity={0.85} onPress={handleSendMessage}>
                <Ionicons name="send" size={18} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>

      {/* Create New Post Modal */}
      <Modal visible={isCreateModalOpen} animationType="slide" transparent={false} statusBarTranslucent onRequestClose={() => setIsCreateModalOpen(false)}>
        <SafeAreaView style={styles.modalFullContainer} edges={['top', 'bottom']}>
          <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <View style={styles.topHeader}>
            <TouchableOpacity
              onPress={() => setIsCreateModalOpen(false)}
              style={styles.backBtn}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Ionicons name="close" size={22} color="#0F172A" />
            </TouchableOpacity>
            <Text style={styles.headerTitle}>{isUrdu ? 'نئی کمیونٹی پوسٹ' : 'Create Community Post'}</Text>
            <View style={{ width: 40 }} />
          </View>

          <ScrollView
            style={styles.feedScroll}
            contentContainerStyle={styles.feedContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            <Text style={styles.inputLabel}>{isUrdu ? 'پوسٹ کا عنوان *' : 'Post Title *'}</Text>
            <TextInput
              style={styles.formInput}
              value={newTitle}
              onChangeText={setNewTitle}
              placeholder="e.g. Sowing date experience in Faisalabad"
              placeholderTextColor="#94A3B8"
            />

            <Text style={styles.inputLabel}>{isUrdu ? 'موضوع منتخب کریں' : 'Category'}</Text>
            <View style={styles.typeSelectorRow}>
              {POST_CATEGORIES.filter((c) => c.key !== 'all').map((cat) => (
                <TouchableOpacity
                  key={cat.key}
                  style={[styles.typeOptionPill, newCategory === cat.key && styles.typeOptionPillActive]}
                  onPress={() => setNewCategory(cat.key)}>
                  <Text style={[styles.typeOptionText, newCategory === cat.key && styles.typeOptionTextActive]}>
                    {isUrdu ? cat.labelUr : cat.labelEn}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.inputLabel}>{isUrdu ? 'تفصیل اور پیغام *' : 'Description / Advice *'}</Text>
            <TextInput
              style={[styles.formInput, { height: 120, textAlignVertical: 'top' }]}
              multiline
              value={newContent}
              onChangeText={setNewContent}
              placeholder={isUrdu ? 'اپنا زرعی تجربہ یا سوال تفصیل سے لکھیں...' : 'Share your agronomic observations, questions, or crop tips...'}
              placeholderTextColor="#94A3B8"
            />

            <Text style={styles.inputLabel}>{isUrdu ? 'تصویر کا لنک (اختیاری)' : 'Image URL (Optional)'}</Text>
            <TextInput
              style={styles.formInput}
              value={newImageUrl}
              onChangeText={setNewImageUrl}
              placeholder="https://..."
              placeholderTextColor="#94A3B8"
            />

            <TouchableOpacity
              style={[
                styles.submitPostBtn,
                postStatus === 'success' && { backgroundColor: '#15803D' },
                postStatus === 'sending' && { opacity: 0.7 },
              ]}
              disabled={postStatus === 'sending' || postStatus === 'success'}
              activeOpacity={0.85}
              onPress={handleCreatePost}>
              {postStatus === 'sending' ? (
                <>
                  <ActivityIndicator size="small" color="#FFFFFF" />
                  <Text style={styles.submitPostBtnText}>{isUrdu ? 'شائع ہو رہا ہے...' : 'Publishing...'}</Text>
                </>
              ) : postStatus === 'success' ? (
                <>
                  <Ionicons name="sparkles" size={18} color="#FFFFFF" />
                  <Text style={styles.submitPostBtnText}>{isUrdu ? 'پوسٹ شائع ہو گئی!' : 'Published!'}</Text>
                </>
              ) : (
                <>
                  <Ionicons name="paper-plane" size={18} color="#FFFFFF" />
                  <Text style={styles.submitPostBtnText}>
                    {isUrdu ? 'کمیونٹی میں شائع کریں' : 'Publish to Farmers Hub'}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>

      {/* Public Farmer Profile Modal */}
      <UserProfileModal
        visible={!!selectedProfileUserId}
        userId={selectedProfileUserId}
        initialData={selectedProfileInitialData}
        onClose={() => {
          setSelectedProfileUserId(null);
          setSelectedProfileInitialData(undefined);
        }}
        onStartChat={(uid, uname) => handleStartChatWithUser(uid, uname)}
      />
    </SafeAreaView>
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
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  headerTitle: {
    fontSize: 17,
    fontFamily: FontFamily.bold,
    color: '#0F172A',
  },
  headerSubtitle: {
    fontSize: 11,
    fontFamily: FontFamily.regular,
    color: '#64748B',
    marginTop: 2,
  },
  createPostBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#16A34A',
    minHeight: 40,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: Radius.md,
    ...PrimaryButtonShadow,
  },
  createPostBtnText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontFamily: FontFamily.bold,
  },
  subTabsRow: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  subTabItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    minHeight: 46,
    paddingHorizontal: 10,
    paddingVertical: 12,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  subTabItemActive: {
    borderBottomColor: '#16A34A',
  },
  subTabText: {
    fontSize: 13,
    fontFamily: FontFamily.medium,
    color: '#64748B',
  },
  subTabTextActive: {
    fontFamily: FontFamily.bold,
    color: '#16A34A',
  },
  categoriesBar: {
    backgroundColor: '#FFFFFF',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  categoriesScroll: {
    paddingHorizontal: 16,
    gap: 8,
  },
  categoryPill: {
    minHeight: 38,
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: Radius.full,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  categoryPillActive: {
    backgroundColor: '#16A34A',
    borderColor: '#16A34A',
  },
  categoryPillText: {
    fontSize: 12,
    fontFamily: FontFamily.medium,
    color: '#475569',
  },
  categoryPillTextActive: {
    color: '#FFFFFF',
    fontFamily: FontFamily.semiBold,
  },
  feedScroll: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  feedContent: {
    padding: 16,
    paddingBottom: 40,
  },
  feedThumbFab: {
    position: 'absolute',
    bottom: 18,
    right: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#16A34A',
    minHeight: 50,
    paddingHorizontal: 20,
    paddingVertical: 13,
    borderRadius: Radius.full,
    ...PrimaryButtonShadow,
  },
  feedThumbFabText: {
    fontSize: 13.5,
    fontFamily: FontFamily.bold,
    color: '#FFFFFF',
  },
  postCard: {
    ...CardStyle,
    borderRadius: Radius.xl,
    padding: 20,
    marginBottom: 16,
  },
  postAuthorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  authorAvatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(22, 163, 74, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: {
    fontSize: 15,
    fontFamily: FontFamily.bold,
    color: '#16A34A',
  },
  authorName: {
    fontSize: 14.5,
    fontFamily: FontFamily.bold,
    color: '#0F172A',
  },
  authorDistrict: {
    fontSize: 11.5,
    fontFamily: FontFamily.regular,
    color: 'rgba(15, 23, 42, 0.62)',
    marginTop: 1,
  },
  categoryBadge: {
    backgroundColor: '#F0FDF4',
    paddingVertical: 4,
    paddingHorizontal: 9,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: 'rgba(22, 163, 74, 0.14)',
  },
  categoryBadgeText: {
    fontSize: 10,
    fontFamily: FontFamily.bold,
    color: '#16A34A',
    textTransform: 'capitalize',
  },
  postTitle: {
    fontSize: 16,
    fontFamily: FontFamily.bold,
    color: '#0F172A',
    marginBottom: 6,
  },
  postContentText: {
    fontSize: 13.5,
    lineHeight: 21,
    fontFamily: FontFamily.regular,
    color: 'rgba(15, 23, 42, 0.80)',
  },
  postImage: {
    width: '100%',
    height: 188,
    borderRadius: Radius.md,
    marginTop: 12,
  },
  engagementRow: {
    flexDirection: 'row',
    gap: 20,
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  engagementBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 38,
    paddingHorizontal: 6,
    gap: 6,
  },
  engagementText: {
    fontSize: 12.5,
    fontFamily: FontFamily.semiBold,
    fontVariant: ['tabular-nums'],
    color: 'rgba(15, 23, 42, 0.62)',
  },
  commentsContainer: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    gap: 8,
  },
  singleComment: {
    backgroundColor: '#F8FAFC',
    padding: 10,
    borderRadius: Radius.sm,
  },
  commentAuthor: {
    fontSize: 11.5,
    fontFamily: FontFamily.bold,
    color: '#0F172A',
  },
  commentContent: {
    fontSize: 12.5,
    fontFamily: FontFamily.regular,
    color: 'rgba(15, 23, 42, 0.80)',
    marginTop: 2,
  },
  commentInputRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 6,
  },
  commentInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: Radius.md,
    paddingHorizontal: 12,
    minHeight: 42,
    fontSize: 12.5,
    color: '#0F172A',
    backgroundColor: '#FFFFFF',
  },
  commentSendBtn: {
    backgroundColor: '#16A34A',
    minWidth: 44,
    minHeight: 42,
    paddingHorizontal: 14,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  farmerCard: {
    ...CardStyle,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: Radius.lg,
    padding: 16,
    marginBottom: 12,
  },
  farmerAvatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: 'rgba(59, 130, 246, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  farmerName: {
    fontSize: 14.5,
    fontFamily: FontFamily.bold,
    color: '#0F172A',
  },
  farmerDistrict: {
    fontSize: 11.5,
    fontFamily: FontFamily.regular,
    color: 'rgba(15, 23, 42, 0.62)',
    marginTop: 2,
  },
  connectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#16A34A',
    minHeight: 38,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: Radius.sm,
  },
  connectedBtn: {
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#BBF7D0',
  },
  connectBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontFamily: FontFamily.bold,
  },
  connectedBtnText: {
    color: '#16A34A',
  },
  chatShortcutBtn: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.sm,
    backgroundColor: '#F1F5F9',
  },
  conversationItem: {
    ...CardStyle,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: Radius.lg,
    padding: 16,
    marginBottom: 12,
  },
  convName: {
    fontSize: 14.5,
    fontFamily: FontFamily.bold,
    color: '#0F172A',
  },
  convLastMessage: {
    fontSize: 12.5,
    fontFamily: FontFamily.regular,
    color: 'rgba(15, 23, 42, 0.62)',
    marginTop: 3,
  },
  unreadBadge: {
    backgroundColor: '#16A34A',
    borderRadius: 10,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  unreadBadgeText: {
    ...MetricNumberStyle,
    color: '#FFFFFF',
    fontSize: 10.5,
  },
  chatModalContainer: {
    flex: 1,
    backgroundColor: '#F1F5F9',
  },
  chatHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  chatHeaderProfileTouch: {
    flex: 1,
    marginLeft: 12,
    flexDirection: 'row',
    alignItems: 'center',
  },
  chatHeaderAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  chatHeaderName: {
    fontSize: 15,
    fontFamily: FontFamily.bold,
    color: '#0F172A',
  },
  chatHeaderStatus: {
    fontSize: 11,
    fontFamily: FontFamily.regular,
    color: '#16A34A',
  },
  chatMessagesScroll: {
    flex: 1,
  },
  chatMessagesContent: {
    padding: 16,
    gap: 8,
  },
  messageBubbleWrap: {
    width: '100%',
    flexDirection: 'row',
  },
  myBubbleWrap: {
    justifyContent: 'flex-end',
  },
  otherBubbleWrap: {
    justifyContent: 'flex-start',
  },
  messageBubble: {
    maxWidth: '80%',
    borderRadius: 16,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  myBubble: {
    backgroundColor: '#16A34A',
  },
  otherBubble: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  messageText: {
    fontSize: 13.5,
    lineHeight: 19,
    fontFamily: FontFamily.regular,
  },
  myMessageText: {
    color: '#FFFFFF',
  },
  otherMessageText: {
    color: '#0F172A',
  },
  chatInputBar: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    gap: 8,
  },
  chatInput: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 22,
    paddingHorizontal: 16,
    minHeight: 44,
    fontSize: 14,
    color: '#0F172A',
  },
  chatSendBtn: {
    backgroundColor: '#16A34A',
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    ...PrimaryButtonShadow,
  },
  inputLabel: {
    fontSize: 12.5,
    fontFamily: FontFamily.semiBold,
    color: '#0F172A',
    marginBottom: 6,
    marginTop: 12,
  },
  formInput: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: Radius.md,
    paddingHorizontal: 14,
    paddingVertical: 11,
    minHeight: 46,
    fontSize: 14,
    fontFamily: FontFamily.medium,
    backgroundColor: '#FFFFFF',
    color: '#0F172A',
  },
  typeSelectorRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 6,
  },
  typeOptionPill: {
    minHeight: 38,
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: Radius.full,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  typeOptionPillActive: {
    backgroundColor: '#16A34A',
    borderColor: '#16A34A',
  },
  typeOptionText: {
    fontSize: 12,
    fontFamily: FontFamily.medium,
    color: '#475569',
  },
  typeOptionTextActive: {
    color: '#FFFFFF',
    fontFamily: FontFamily.bold,
  },
  submitPostBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#16A34A',
    minHeight: 52,
    paddingVertical: 14,
    borderRadius: Radius.md,
    marginTop: 24,
    ...PrimaryButtonShadow,
  },
  submitPostBtnText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontFamily: FontFamily.bold,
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
  emptyFeedBox: {
    ...CardStyle,
    borderRadius: Radius.xl,
    paddingVertical: 40,
    paddingHorizontal: 24,
    marginTop: 10,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  emptyIconBadge: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(22, 163, 74, 0.10)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyFeedTitle: {
    fontSize: 16,
    fontFamily: FontFamily.bold,
    color: '#0F172A',
    textAlign: 'center',
  },
  emptyFeedText: {
    fontSize: 13,
    lineHeight: 19,
    fontFamily: FontFamily.regular,
    color: 'rgba(15, 23, 42, 0.62)',
    textAlign: 'center',
    maxWidth: 260,
  },
  emptyActionCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#16A34A',
    minHeight: 46,
    paddingHorizontal: 20,
    paddingVertical: 11,
    borderRadius: Radius.full,
    marginTop: 8,
    ...PrimaryButtonShadow,
  },
  emptyActionCtaText: {
    fontSize: 13.5,
    fontFamily: FontFamily.bold,
    color: '#FFFFFF',
  },
  farmerSearchContainer: {
    ...CardStyle,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: Radius.md,
    minHeight: 46,
    marginBottom: 8,
  },
  farmerSearchInput: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 10,
    fontSize: 13.5,
    fontFamily: FontFamily.medium,
    color: '#0F172A',
  },
  quickDistrictRow: {
    gap: 6,
    paddingBottom: 12,
  },
  quickDistrictChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: Radius.full,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  quickDistrictChipActive: {
    backgroundColor: 'rgba(22, 163, 74, 0.10)',
    borderColor: '#16A34A',
  },
  quickDistrictChipText: {
    fontSize: 11.5,
    fontFamily: FontFamily.medium,
    color: '#475569',
  },
  quickDistrictChipTextActive: {
    fontFamily: FontFamily.bold,
    color: '#15803D',
  },
  resultsSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  resultsCountText: {
    fontSize: 11.5,
    fontFamily: FontFamily.medium,
    color: 'rgba(15, 23, 42, 0.62)',
  },
  resultsPageBadge: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
    fontVariant: ['tabular-nums'],
    color: '#16A34A',
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  emptyFarmersBox: {
    paddingVertical: 40,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 8,
    marginTop: 6,
  },
  emptyFarmersText: {
    fontSize: 13,
    fontFamily: FontFamily.medium,
    color: '#64748B',
    textAlign: 'center',
  },
  resetSearchBtn: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 8,
    marginTop: 4,
  },
  resetSearchBtnText: {
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
    color: '#0F172A',
  },
  paginationBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 10,
    marginTop: 12,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...CardStyle,
  },
  pageBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  pageBtnDisabled: {
    backgroundColor: '#F1F5F9',
    borderColor: '#E2E8F0',
    opacity: 0.6,
  },
  pageBtnText: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
    color: '#0F172A',
  },
  pageBtnTextDisabled: {
    color: '#94A3B8',
  },
  pageIndicatorPill: {
    backgroundColor: '#F0FDF4',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#BBF7D0',
  },
  pageIndicatorText: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
    color: '#15803D',
  },
  reqTabBadge: {
    backgroundColor: '#EF4444',
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    marginLeft: 2,
  },
  reqTabBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontFamily: FontFamily.bold,
  },
  requestsSection: {
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#BBF7D0',
    borderRadius: 14,
    padding: 12,
    marginBottom: 14,
  },
  requestsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
  },
  requestsHeaderTitle: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
    color: '#15803D',
  },
  requestCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 10,
    marginTop: 6,
    borderWidth: 1,
    borderColor: '#DCFCE7',
  },
  acceptReqBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#16A34A',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
  },
  acceptReqBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontFamily: FontFamily.bold,
  },
  rejectReqBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pendingSentBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
  },
  pendingSentBtnText: {
    color: '#B45309',
    fontSize: 12,
    fontFamily: FontFamily.bold,
  },
});
