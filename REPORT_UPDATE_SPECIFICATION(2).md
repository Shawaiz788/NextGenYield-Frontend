# NextGenYield FYP Report (`main.pdf`) — Complete Changes & Updates Guide

This document lists **every section, table, figure, use case, and reference** in `main.pdf` that needs to be updated to stay 100% consistent with the upgraded **Declarative Deterministic Agronomic Rule Engine**, **Data Dictionary**, **Offline Degraded Mode**, and **What-If Simulator**.

Every entry gives the **exact section & PDF page in `main.pdf`**, **what currently exists**, and the **exact updated content/tables/diagrams** to put in your report.

---

## Quick Checklist of All Report Updates

| # | Report Location (`main.pdf`) | Page (Report / PDF) | Change Type | Summary |
| :--- | :--- | :--- | :--- | :--- |
| 1 | **§2.7 Constraints** | p. 6 / PDF p. 18 | Update | Clarify verified sources vs. tagged engineering heuristics + expert sign-off workflow (AARI/extension officer). |
| 2 | **Table 4.6 (UC-6: Retrieving Agronomic Advisory)** | p. 35 / PDF p. 47 | Update | Add weather/soil/variety/fertilizer-type context, stage fusion fallback ("no scan yet"), and degraded-weather alt-flow (`2-B`). |
| 3 | **§4.4.2 Reliability & Availability** | p. 29 / PDF p. 41 | Minor Add | Note local per-field cached decision with `computed_at` stale badge and explicit `weather_source: "unavailable"` fallback. |
| 4 | **§4.4.4 Reusability & Maintainability** | p. 30 / PDF p. 42 | Confirm & Cite | Explicitly reference `wheat_punjab_v1.json` (`ruleset_version`) as the fulfillment of "rules in configuration schemas, not conditional code". |
| 5 | **Table 4.11 (`Field` Data Dictionary)** | p. 50 / PDF p. 62 | Add 5 Columns | Add `SoilTexture`, `SoilFertility`, `IsSaline`, `WaterSource`, `WarabandiWeekday`. |
| 6 | **Table 4.12 (`CropCycle` Data Dictionary)** | p. 51 / PDF p. 63 | Add 1 Column | Add `FertilizerType` (keeping `FertilizerCompany` strictly for brand). |
| 7 | **Table 4.15 (`IrrigationSchedule` Data Dictionary)** | p. 52 / PDF p. 64 | Add 1 Column | Add `CompletedAt` timestamp (needed to reset FAO-56 soil water depletion to Field Capacity). |
| 8 | **Table 4.17 (`AgronomicAdvisoryRule` Data Dictionary)** | p. 52 / PDF p. 64 | Clarify | Note it serves as the baseline static stage fallback alongside the versioned `wheat_punjab_v1.json` ruleset. |
| 9 | **[NEW] Table 4.18 (`AdvisoryDecisionLog` Data Dictionary)** | p. 52–53 / PDF p. 64 | New Table | Document the new deduplicated decision & weather snapshot log table (audit trail + Phase-2 ML calibration readiness). |
| 10 | **Figure 5.9 (Sequence Diagram — Retrieving Agronomic Advisory)** | p. 70 / PDF p. 82 | Redraw Diagram | Add `WeatherService (Open-Meteo)`, `RulesetLoader (JSON)`, `StageFusion (GDD + ViT-B/14)`, `SequentialFertilizerCalc`, and `AdvisoryDecisionLog` steps + offline/weather-unavailable alt branch. |
| 11 | **§5.7.2 Rule-Based Advice (Policies & Tactics)** | p. 74 / PDF p. 86 | Expand | Document the declarative JSON ruleset, 4-tier conflict precedence table, monotonic stage fusion policy, closed-form sequential NPK calculation (brand → grade), and `sourced` vs. `heuristic` transparency. |
| 12 | **§6.2.2 Backend Services & Agronomic Decision Engine** | p. 77–78 / PDF p. 89–90 | Expand | Document the new endpoints (`/decision/{field_id}`, `/evaluate`, `/decision/{field_id}/history`), FAO-56 spring-wheat interpolated $K_c$ water balance, hourly leaf-wetness rust index, wind-gust lodging guardrails, What-If Simulator, and boundary/monotonicity/golden-scenario tests. |
| 13 | **§7.2 & §7.3 Objectives & FYP-II Plan** | p. 80 / PDF p. 92 | Update | Reflect completed deterministic rule engine + What-If Simulator, and add AARI/extension officer sign-off + Phase-2 ML calibration from `AdvisoryDecisionLog` to FYP-II. |
| 14 | **References / Bibliography** | End of Report | Add Citations | Add FAO-56 (Allen et al., 1998), Punjab Agri Dept / SFRI Wheat Production Plan, WRI/AARI & AZRI variety publications, USDA-ARS Stripe Rust, PCRWR/CIMMYT Raised Bed Wheat, and Punjab Pest Warning ETL. |
| 15 | **Table 4.11 (`FarmEmployee`) & UC-11** | See `REPORT_UPDATE_SPECIFICATION(1).md` | Schema & Flow Update | Consent-based employee invitation lifecycle: `status` defaults to `'invited'` (`invited`, `active`, `rejected`, `suspended`), plus `InvitationMessage`, `InvitedAt`, and `RespondedAt` columns; advisory read access (`_verify_field_read_access`) strictly enforces `status = 'active'`. |

---

## Detailed Section-by-Section Changes

### 1. Chapter 2 — §2.7 Constraints (Report p. 6 / PDF p. 18)
- **What to update**: Where the report states that advisory rules are "verified and validated", add one precise sentence distinguishing:
  - **Sourced Parameters (`confidence: "sourced"`)**: Directly cited from FAO Irrigation & Drainage Paper 56 (Tables 12, 19, 22), Punjab Agriculture Department / SFRI Wheat Production Plan, WRI/AARI Faisalabad & AZRI Bhakkar cultivar sheets, USDA-ARS Cereal Disease Laboratory, and Punjab Pest Warning.
  - **Engineering Heuristics (`confidence: "heuristic"`)**: Explicitly tagged operational weights (such as cultivar rust-susceptibility scaling factors, 7-day utility scoring weights, and organic-manure nutrient credit percentages) that are exposed transparently in the rule trace and scheduled for formal agronomic sign-off by an AARI/Punjab Extension Officer during FYP-II field validation.

---

### 2. Chapter 4 — Table 4.6 (Use Case 6: Retrieving Agronomic Advisory & Growth Guidance, Report p. 35 / PDF p. 47)
- **Summary (Updated)**:
  > *"The system provides verified, deterministic, and explainable agronomic guidance by fusing the crop's growth stage (ViT-B/14 scan + Growing Degree Days), field soil profile, wheat cultivar, fertilizer chemistry, schedule history, and live 7-day weather forecast."*
- **Pre-Conditions (Updated)**:
  > *"An active crop cycle exists for the selected field. (A ViT-B/14 canopy observation is used when recent and confident; if no scan exists yet, the system falls back deterministically to the GDD/DAS expected stage and prompts a canopy scan.)"*
- **Basic Flow (Updated Steps 2–3)**:
  - **Step 2**: *"Deterministic engine loads the versioned JSON ruleset (`wheat_punjab_v1.json`), fuses ViT-B/14 stage with GDD-expected stage, fetches past 14-day + 7-day forecast weather from Open-Meteo, computes FAO-56 water balance & climate stress indices, calculates exact fertilizer bags via brand-mapped sequential stoichiometry, and evaluates priority-ordered rules."*
  - **Step 3**: *"Farmer views the live Advisory Card (action badges, optimal 7-day window, exact bag counts, expandable 'Why this recommendation?' rule trace with citations) and can optionally open the What-If Scenario Simulator."*
- **Alternative Flow (Add `2-B`)**:
  - **`2-A` (Network outage / backend unreachable)**: *"Mobile client displays the last locally cached `AgronomicDecisionResponse` with a 'Cached · updated X ago' badge alongside the unreachable banner (Retry / Continue Offline)."*
  - **`2-B` (Upstream Open-Meteo weather API unavailable)**: *"Backend returns `weather_source: 'unavailable'`, disables 7-day weather window recommendations (`weather_windows_available: false`), evaluates GDD/DAS baseline rules only, and displays a clear weather-unavailable notice without fabricating forecast data."*

---

### 3. Chapter 4 — §4.4.2 & §4.4.4 Non-Functional Requirements (Report p. 29–30 / PDF p. 41–42)
- **§4.4.2 (Reliability and Availability)**:
  - Add bullet: *"The advisory service must degrade gracefully when external weather telemetry is unavailable by reverting to GDD/DAS baseline rules (`weather_source: 'unavailable'`) without fabricating forecast windows, while the mobile client caches the latest decision per field with a visible staleness timestamp."*
- **§4.4.4 (Reusability and Maintainability)**:
  - Confirm compliance: *"Implemented via a versioned declarative JSON configuration schema (`wheat_punjab_v1.json`, tracked via `ruleset_version` in every decision log), separating agronomic thresholds, conflict precedence, and bilingual templates from the Python evaluation engine so parameters can be updated without mobile recompilation."*

---

### 4. Chapter 4 — §4.9.2 Data Dictionary Updates (Report p. 50–52 / PDF p. 62–64)

Update the intro sentence from *"eight entity specifications (Table 4.10 ... Table 4.17)"* to *"nine core agronomic entity specifications (Table 4.10 through Table 4.18)"*.

#### A. Add Rows to Table 4.11: `Field` Table Data Dictionary
| Attribute | Data Type | Null | Relation | Rel Type | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `SoilTexture` | `Varchar(25)` | Yes | - | - | USDA soil texture class (`Sandy Loam`, `Loam`, `Clay Loam`, `Clay`). Default: `Clay Loam`. |
| `SoilFertility` | `Varchar(15)` | Yes | - | - | Punjab SFRI fertility tier (`poor`, `medium`, `fertile`). Default: `medium`. |
| `IsSaline` | `Boolean` | No | - | - | Orthogonal salinity/alkalinity flag (`true`/`false`); triggers leaching & Zinc/Gypsum rules. |
| `WaterSource` | `Varchar(30)` | Yes | - | - | Primary irrigation supply (`canal`, `tubewell`, `both`, `solar_pump`). |
| `WarabandiWeekday` | `Integer` | Yes | - | - | Weekly canal water-turn day (`0=Mon` .. `6=Sun`) for warabandi-constrained scheduling. |

#### B. Add Row to Table 4.12: `CropCycle` Table Data Dictionary
| Attribute | Data Type | Null | Relation | Rel Type | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `FertilizerType` | `Varchar(30)` | Yes | - | - | Selected fertilizer chemistry (`dap_urea`, `nitrophos_can`, `ssp_urea`, `organic_urea`); kept separate from `FertilizerCompany` brand. |

#### C. Add Row to Table 4.15: `IrrigationSchedule` Table Data Dictionary
| Attribute | Data Type | Null | Relation | Rel Type | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `CompletedAt` | `Timestamp` | Yes | - | - | Exact completion timestamp used to reset FAO-56 root-zone soil depletion to Field Capacity (`0 mm`). |

#### D. Add New Table 4.18: `AdvisoryDecisionLog` Table Data Dictionary
| Attribute | Data Type | Null | Relation | Rel Type | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `LogID` | `Varchar(50)` | No (PK) | - | - | Unique identifier for logged deterministic advisory snapshot. |
| `FieldID` | `Varchar(50)` | No (FK) | `Field` | Many-to-One | Land parcel for which the decision was computed. |
| `CycleID` | `Varchar(50)` | Yes (FK) | `CropCycle` | Many-to-One | Active crop cycle at evaluation time. |
| `UserID` | `Varchar(50)` | No (FK) | `User` | Many-to-One | Authenticated user who triggered the live evaluation. |
| `RulesetVersion` | `Varchar(30)` | No | - | - | Version string of declarative JSON ruleset (e.g., `wheat_punjab_v1.0.0`) for exact reproducibility. |
| `AsOfDate` | `Date` | No | - | - | Explicit evaluation date passed into the deterministic engine. |
| `EffectiveStageIndex` | `Integer` | No | - | - | Fused growth stage index (`0–5`) after GDD + ViT-B/14 validation. |
| `StageSource` | `Varchar(20)` | No | - | - | Stage provenance (`vision_ai`, `gdd_calendar`, `das_fallback`). |
| `WeatherSource` | `Varchar(25)` | No | - | - | Weather provenance (`live_open_meteo`, `unavailable`). |
| `InputHash` | `Varchar(64)` | No | - | - | SHA-256 hash of normalized input snapshot (used for log deduplication). |
| `OutputHash` | `Varchar(64)` | No | - | - | SHA-256 hash of computed decision payload. |
| `InputContext` | `JSONB` | No | - | - | Snapshot of field, soil, cycle, schedules, and weather inputs. |
| `ComputedIndices` | `JSONB` | No | - | - | Snapshot of GDD, $ET_c$, depletion, $VPD$, Rust hours, Heat, and Lodging indices. |
| `DecisionSummary` | `JSONB` | No | - | - | Action codes, optimal windows, bag totals, and rule trace IDs (excludes What-If simulations). |
| `CreatedAt` | `Timestamp` | No | - | - | Record creation timestamp (deduplicated: max 1/field/day unless hash changes). |

---

### 5. Chapter 5 — Figure 5.9 (Updated Sequence Diagram, Report p. 70 / PDF p. 82)

Redraw Figure 5.9 to show the weather fetch, declarative ruleset, stage fusion, sequential fertilizer calculation, deduplicated logging, and offline/weather-unavailable fallback:

```mermaid
sequenceDiagram
    actor Farmer
    participant App as Mobile App (Expo)
    participant Cache as Local Cache
    participant API as FastAPI Advisory Router
    participant DB as PostgreSQL (Supabase)
    participant Weather as WeatherService (Open-Meteo)
    participant Engine as DecisionEngine + Ruleset JSON

    Farmer->>App: Open Field Dashboard
    App->>API: GET /api/v1/advisory/decision/{field_id}
    alt Network Unreachable
        App->>Cache: Load last cached decision + computed_at
        Cache-->>App: Cached decision payload
        App-->>Farmer: Show Advisory + "Cached (stale)" badge + Retry Banner
    else Backend Reachable
        API->>DB: Load Field, Active Cycle, Schedules, Latest Observation
        DB-->>API: Field & Cycle State
        API->>Weather: Fetch past_days=14 + forecast_days=7 (lat, lng)
        alt Open-Meteo Available
            Weather-->>API: Live Daily + Hourly Weather (weather_source=live_open_meteo)
        else Open-Meteo Timeout / Error
            Weather-->>API: None (weather_source=unavailable)
        end
        API->>Engine: evaluate(state, weather, wheat_punjab_v1.json, as_of_date)
        Engine->>Engine: 1. Compute GDD & Fuse Vision Stage (monotonic ±1 check)
        Engine->>Engine: 2. FAO-56 Interpolated Kc Water Balance & Stress Indices
        Engine->>Engine: 3. Sequential NPK Bag Calc (Brand → Grade)
        Engine->>Engine: 4. Evaluate 4-Tier Precedence Rules + 7-Day Windows
        Engine-->>API: AgronomicDecisionResponse + RuleTrace + Hashes
        API->>DB: Upsert AdvisoryDecisionLog (only if hash changed / once per day)
        API-->>App: 200 OK (AgronomicDecisionResponse)
        App->>Cache: Persist latest decision + computed_at
        App-->>Farmer: Display Live Actions, Exact Bags, 7-Day Window & "Why?" Trace
    end
```

---

### 6. Chapter 5 — §5.7.2 Rule-Based Advice (Policies & Tactics, Report p. 74 / PDF p. 86)

Add the following **four structured subsections** to §5.7.2:

1. **Declarative Versioned Ruleset Architecture (§4.4.4 Compliance)**:
   - Explain that agronomic parameters and decision rules are stored in `wheat_punjab_v1.json` (versioned by `ruleset_version`) rather than hardcoded Python conditionals. Every rule specifies `rule_id`, `domain`, `precedence_tier`, `conditions`, `action_code`, `message_en/ur`, `citation`, and `confidence` (`sourced` vs. `heuristic`).
   - State the formal determinism guarantee: *for any fixed tuple `(field_state, weather_snapshot, ruleset_version, as_of_date)`, the engine produces an identical, reproducible output and SHA-256 output hash.*

2. **Four-Tier Conflict Precedence Policy**:
   Include this exact table in §5.7.2:

   | Precedence Tier | Category | Examples | Conflict Resolution Policy |
   | :--- | :--- | :--- | :--- |
   | **Tier 1 (Highest)** | Hard Safety & Crop-Loss Holds | Harvest watering cutoff (`15d` pre-harvest); Wind-gust lodging block (`≥24 km/h` at Stage ≥ 2); Spray drift (`>15 km/h`) / inversion (`<3 km/h`); Morning anthesis spray block | Overrides all lower tiers. If *Anthesis Heat Stress* (`>30 °C`) coincides with *High Wind Gusts* (`≥24 km/h`), daytime flood irrigation is blocked and replaced by a calm night/early-morning light cooling advisory. |
   | **Tier 2** | Critical Phenological & Disease Triggers | CRI irrigation (`20–25 DAS`); Hourly leaf-wetness Stripe Rust alert (`T ∈ [7,18]°C`, `RH ≥ 90%` / `T-Td ≤ 2°C` for `≥6h`); Terminal heat cooling (when calm); Aphid scouting alert (`25/tiller` ETL) | Overrides routine schedule delays unless blocked by Tier 1 safety holds. |
   | **Tier 3** | Catch-Up & Cutoff Rules | Missed 1st Urea split past `DAS 35` → catch-up guidance; Post-Booting (`Stage ≥ 3`) → block granular soil N topdress | Prevents obsolete or late-stage harmful recommendations. |
   | **Tier 4 (Lowest)** | Routine Schedule & Window Optimization | FAO-56 moisture depletion trigger (`depletion ≥ RAW`); 7-day forecast window scoring; Warabandi water-turn alignment; Light-rain (`5–10 mm`) Urea incorporation bonus | Optimizes timing within safe agronomic windows. |

3. **Monotonic Stage Fusion Policy (Mitigating Real-World Smartphone Domain Shift)**:
   - Reference §6.2.3 (`66.74%` handheld accuracy, adjacent-stage-only errors):
     - Compute `gdd_expected_stage` from cumulative Growing Degree Days (base `0 °C`) since `sowing_date` (handling late sowing and warm winters, directly addressing the critique of calendar-only tracking in Chapter 2/3).
     - Accept the latest ViT-B/14 observation if and only if: (a) `confidence >= 0.70`, (b) `observation_age <= 14 days`, (c) `|vision_stage - gdd_expected_stage| <= 1`, and (d) `vision_stage >= last_accepted_stage` (monotonicity).
     - Otherwise, retain `gdd_expected_stage`, log `stage_source: "gdd_calendar"`, and prompt the farmer for a clearer canopy rescan.

4. **Simple Closed-Form Sequential Fertilizer Calculation (Alternative Considered: SciPy LP)**:
   - Document the design trade-off in the same *"Alternative Considered"* style used throughout §5.7:
     - *Selected Approach*: Closed-form step-by-step sequential stoichiometric calculation (satisfy $P_2O_5$ via brand-mapped P-carrier → credit its N contribution → satisfy remaining $N$ via N-carrier → satisfy $K_2O$ via SOP → round up to `0.25 bag` increments → verify lodging cap).
     - *Alternative Considered*: General Linear Programming (`scipy.optimize.linprog`). Not selected for production because each fertilizer chemistry portfolio contains only 2–3 carriers; the sequential formula achieves the identical exact minimum-cost bag count with zero heavy scientific-library dependencies, zero cross-environment solver variance, and transparent step-by-step arithmetic that farmers can verify on paper.

---

### 7. Chapter 6 — §6.2.2 Backend Services & Agronomic Decision Engine (Report p. 77–78 / PDF p. 89–90)

Expand §6.2.2 to describe:
1. **New REST Endpoints**:
   - `GET /api/v1/advisory/decision/{field_id}`: Live context-aware deterministic decision with deduplicated `AdvisoryDecisionLog` recording.
   - `POST /api/v1/advisory/evaluate`: Stateless **What-If Scenario Simulator** endpoint (zero DB side effects; powers the mobile What-If Simulator modal).
   - `GET /api/v1/advisory/decision/{field_id}/history`: Retrieves historical decision snapshots.
2. **Biophysical Models Implemented**:
   - **FAO-56 Spring Wheat Water Balance**: Daily linearly interpolated $K_c$ (`0.30 → 1.15 → 0.30`), Table 19 soil hydraulic capacities (`Sandy Loam 120`, `Loam 150`, `Clay Loam 160`, `Clay 140 mm/m`), Table 22 dynamic depletion fraction $p = \text{clip}(0.55 + 0.04(5 - ET_c), 0.10, 0.80)$, Raised Bed water-efficiency credit (`0.78`), and depletion reset to Field Capacity upon completed irrigation (`past_days=14` Open-Meteo history).
   - **Hourly Microclimate & Stress Indices**: Magnus-Tetens Vapor Pressure Deficit ($VPD$), hourly leaf-wetness Stripe Rust risk (`7–18 °C`, `RH ≥ 90%` / `T - Td ≤ 2 °C`, inhibited `>25 °C`), terminal heat stress (`>30 °C` onset, `>35 °C` severe), and `wind_gusts_10m_max` lodging guardrails.
3. **Verification & Test Coverage Summary**:
   - Add a **Golden Scenario & Property Test Summary Table** (to be populated with exact pass results after implementation):
     - Determinism & Hash Reproducibility tests
     - Exact Threshold Boundary tests (`15.0 / 15.1 km/h`, `2.9 / 3.0 km/h`, `25.0 / 25.1 °C`, `18.0 mm`, `24.0 km/h`)
     - Mathematical Monotonicity tests (more rain never raises irrigation urgency; lower fertility never lowers N/P)
     - Conflict Precedence tests (Anthesis Heat + Wind Gusts)
     - Degraded Mode & Log Deduplication tests
     - 8 Golden Agronomic Scenarios (prepared for AARI/extension officer validation sign-off)

---

### 8. Chapter 7 — §7.2 & §7.3 Objectives & FYP-II Work Plan (Report p. 80 / PDF p. 92)

- **§7.2 (Objectives Coverage)**: Add a bullet highlighting the completion of the declarative, weather- and soil-aware deterministic decision engine, brand-mapped sequential fertilizer calculator, offline decision caching, and interactive What-If Scenario Simulator.
- **§7.3 (Plan of Work for FYP-II)**:
  - Add **Item 5 — Agronomic Expert Sign-Off**: Formal validation of `wheat_punjab_v1.json` thresholds and the 8 Golden Scenarios by an AARI Faisalabad / Punjab Agriculture Extension Officer.
  - Add **Item 6 — Phase-2 Telemetry-Backed ML Calibration**: Once multi-season harvest yields are collected alongside `advisory_decision_logs`, train leak-free `GroupKFold(by=field_id)` tabular calibration models (LightGBM / Ridge with SHAP attribution) to fine-tune heuristic weights while retaining Tier-1 deterministic safety rules as permanent outer guardrails.

---

### 9. References to Add to the Bibliography

1. **Allen, R. G., Pereira, L. S., Raes, D., & Smith, M. (1998).** *Crop Evapotranspiration — Guidelines for Computing Crop Water Requirements.* FAO Irrigation and Drainage Paper No. 56, Food and Agriculture Organization of the United Nations, Rome. (Tables 12, 17, 19, 22).
2. **Punjab Agriculture Department / Soil Fertility Research Institute (SFRI) & Wheat Research Institute (WRI), AARI Faisalabad.** *Wheat Production Technology & Soil-Fertility-Based Fertilizer Recommendations for Irrigated Punjab.* Government of Punjab, Pakistan.
3. **WRI / AARI Faisalabad & AZRI Bhakkar Cultivar Releases.** Official agronomic descriptions of *Akbar-2019* (WRI Faisalabad / HarvestPlus), *Dilkash-2020* (WRI Faisalabad, SABRAO J. Breed. Genet.), *Subhani-2021* (WRI Faisalabad, JAPS / J. Agric. Res.), and *Fakhar-e-Bhakkar* (AZRI Bhakkar).
4. **USDA-ARS Cereal Disease Laboratory & CIMMYT.** *Puccinia striiformis f. sp. tritici (Stripe Rust) Epidemiology, Thermal Limits, and Leaf-Wetness Infection Thresholds.*
5. **Directorate General of Pest Warning and Quality Control of Pesticides, Punjab (`agripunjab.gov.pk`) & PARC.** *Integrated Pest Management and Economic Threshold Level (ETL = 25 aphids/tiller) for Wheat Aphids in Punjab.*
6. **Pakistan Council of Research in Water Resources (PCRWR) / PARC / CIMMYT.** *Furrow-Irrigated Raised Bed (FIRB) Wheat Water Savings (15–35%) and Lodging Mitigation in Irrigated Plains of Punjab.*
7. **Zadoks, J. C., Chang, T. T., & Konzak, C. F. (1974).** *A decimal code for the growth stages of cereals.* Weed Research, 14(6), 415–421 (with Spring Wheat GDD Base 0 °C thermal time milestones).
8. **Iowa State University Extension & Agriculture Victoria.** *Spray Drift Management and Atmospheric Temperature Inversion Wind Guidelines (3–15 km/h Safe Application Window).*

---

### 10. Scan Capture Review, Offline Auto-Sync Queue & Advisory UX Refinement Addendum

1. **Pre-Detection Photo Review & Offline Auto-Sync Queue (UC-5 Enhancement):**
   - **Pre-Detection Review Sheet (`frontend/app/(tabs)/scan.tsx`):** Capturing a canopy photo (or picking from gallery) now opens a review sheet first instead of immediately dispatching inference. It freezes the capture-time downward pitch angle (`45°–60°` target indicator) and runs the on-device 2D Laplacian sharpness check (`createImageBitmap(blob)` canvas bridge in `frontend/components/laplacian-blur-checker.tsx`), requiring explicit user confirmation (**Detect Growth Stage**) before sending the image.
   - **Automatic Offline Local Queue (`frontend/services/pending-scan-queue.ts`, `frontend/hooks/use-pending-scans.ts`):** When internet or the ViT-B/14 inference server is unavailable, the captured photo and its quality metadata are automatically persisted locally in `AsyncStorage` (`nextgenyield_pending_scans_v1`). As soon as `useServerHealth` detects the AI server is online again, queued scans are automatically processed in the background and surfaced via an in-screen banner and **Offline Saved Scans** modal.
2. **Observation Precision Guardrail (`backend/app/routers/observations.py`):**
   - Clamped `blur_score` to `[0.0, 9999.99]` (matching PostgreSQL `NUMERIC(6, 2)`), `confidence` to `[0.0, 100.0]`, and `pitch_angle_deg` to `[0.0, 90.0]` before database insertion to prevent `NumericValueOutOfRange` errors on high-frequency sharp canopy images, and aligned `index.tsx` to read the latest `captured_at` observation timestamp with immediate `setQueryData` cache updates.
3. **Farmer-Friendly Home Advisory & Collapsible Fertilizer Breakdown (`frontend/app/(tabs)/index.tsx`):**
   - Replaced raw ruleset identifiers (`wheat_punjab_v1`) and technical acronyms (`ETc`, `GDD`, `VPD`, `kPa`) in the collapsible *"Why this recommendation?"* card with plain-language bilingual condition tiles (*Crop Water Need*, *Crop Age*, *Wind Condition*, *Air Moisture*).
   - Replaced the inline fertilizer numeric summary with a collapsible **Season Fertilizer Needed** breakdown (collapsed by default) showing per-product bags per acre, total bags for field acreage, and estimated PKR cost.
