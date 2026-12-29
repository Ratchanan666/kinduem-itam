# System Architecture, ER Diagram & Database Schema
## ระบบบริหารทรัพย์สิน IT — บริษัท กินดื่ม จำกัด (KINDUEM CO., LTD.)

---

## 1. System Architecture Diagram

```mermaid
flowchart LR
  subgraph Client["Client Devices (Responsive Web)"]
    Browser["Desktop / Tablet / Mobile Browser"]
    Scanner["USB/Bluetooth Barcode Scanner & Camera"]
  end

  subgraph WebEdge["Reverse Proxy / Web Host (ปรับตาม Server ปลายทาง)"]
    StaticFE["React + TypeScript + Vite + Tailwind (Static SPA)"]
  end

  subgraph AppTier["Backend API (Node.js + Express + TypeScript)"]
    MW["Security Middleware: Helmet, CORS, Rate Limit, JWT + DB RBAC, Zod Validation"]
    Routes["REST Routes (/api/*)"]
    Controllers["Controllers (HTTP Layer)"]
    Services["Business Services (Transactions & Row Locking)"]
    Exporters["ExcelJS & PDFKit (Thai Font)"]
  end

  subgraph DataTier["Relational Database"]
    MySQL[("MySQL 8.0 / 8.4 (utf8mb4)\nInnoDB Transactions")]
  end

  Scanner --> Browser
  Browser -->|HTTPS| StaticFE
  Browser -->|/api/* JSON + HttpOnly Cookie| MW
  MW --> Routes --> Controllers --> Services
  Services --> Exporters
  Services -->|Parameterized SQL / Knex| MySQL
```

---

## 2. Entity-Relationship (ER) Diagram

```mermaid
erDiagram
  roles ||--o{ users : assigns
  roles ||--o{ role_permissions : grants
  permissions ||--o{ role_permissions : mapped_to
  departments ||--o{ employees : contains
  employees ||--o| users : links_account
  users ||--o{ refresh_tokens : sessions
  users ||--o{ audit_logs : records

  asset_categories ||--o{ assets : classifies
  departments ||--o{ assets : owns
  locations ||--o{ assets : locates
  employees ||--o{ assets : currently_holds
  assets ||--o{ asset_assignments : custody_history
  employees ||--o{ asset_assignments : receives
  assets ||--o{ asset_status_history : status_log
  assets ||--o| asset_disposals : retired_by

  employees ||--o{ borrow_requests : submits
  borrow_requests ||--|{ borrow_items : includes
  assets ||--o{ borrow_items : borrowed_as
  asset_assignments |o--o| handover_documents : documented_by
  borrow_requests |o--o| handover_documents : documented_by
  users |o--o{ handover_documents : issues

  employees ||--o{ requisition_requests : submits
  requisition_requests ||--|{ requisition_items : includes
  consumables ||--o{ requisition_items : requested_from
  consumables ||--o{ consumable_transactions : stock_ledger
  requisition_items ||--o| consumable_transactions : deducts

  assets ||--o{ repair_requests : reported_on
  employees ||--o{ repair_requests : reported_by
  vendors ||--o{ repair_requests : serviced_by
  repair_requests ||--|{ repair_records : timeline
  repair_requests ||--o{ repair_photos : shows
  users ||--o{ import_batches : imports
```

---

## 3. ตารางฐานข้อมูลทั้งหมด (27 ตาราง) และกลไกรักษาความถูกต้องของข้อมูล

1. **`roles`** (`id` PK, `code` UNIQUE, `name_th`, `description`) — 5 บทบาทหลัก (`admin`, `it_support`, `employee`, `finance`, `purchasing`)
2. **`permissions`** (`id` PK, `code` UNIQUE, `description`) — 30 สิทธิ์ย่อยระดับปฏิบัติการ
3. **`role_permissions`** (`(role_id, permission_id)` PK, FK -> `roles`, `permissions`)
4. **`departments`** (`id` PK, `name` UNIQUE, `is_active`, timestamps)
5. **`employees`** (`id` PK, `employee_code` UNIQUE, `first_name`, `last_name`, `email` UNIQUE, `phone`, `department_id` FK, `position`, `status` ENUM)
6. **`users`** (`id` PK, `username` UNIQUE, `password_hash`, `role_id` FK, `employee_id` UNIQUE FK, `is_active`, `must_change_password`, `failed_attempts`, `locked_until`, `last_login_at`)
7. **`refresh_tokens`** (`id` PK, `user_id` FK, `token_hash` SHA-256 UNIQUE, `expires_at`, `revoked_at`, `ip`, `user_agent`)
8. **`audit_logs`** (`id` PK, `user_id`, `username`, `action`, `entity`, `entity_id`, `old_values` JSON, `new_values` JSON, `ip`, `created_at`) — Append-only ไม่มี API แก้ไขหรือลบ
9. **`asset_categories`** (`id` PK, `code` UNIQUE เช่น `NB`, `PC`, `name` UNIQUE, `is_active`)
10. **`locations`** (`id` PK, `name` UNIQUE, `is_active`)
11. **`assets`** (`id` PK, `asset_code` UNIQUE = ค่า Barcode Code128, `name`, `category_id` FK, `brand`, `model`, `serial_number` UNIQUE, `purchase_date`, `purchase_price` DECIMAL(12,2), `warranty_start_date`, `warranty_end_date`, `useful_life_months`, `department_id` FK, `location_id` FK, `current_employee_id` FK, `status` ENUM, `description`)
12. **`asset_assignments`** (`id` PK, `asset_id` FK, `employee_id` FK, `type` ENUM `permanent|borrow`, `assigned_at`, `returned_at`, `assigned_by` FK, `note`, `open_flag` STORED GENERATED + UNIQUE `(asset_id, open_flag)` ป้องกันการถือครองซ้อน 2 คนในระดับฐานข้อมูล)
13. **`asset_status_history`** (`id` PK, `asset_id` FK, `from_status`, `to_status`, `note`, `changed_by` FK, `changed_at`)
14. **`asset_disposals`** (`id` PK, `asset_id` UNIQUE FK, `disposal_date`, `reason` ENUM, `condition_note`, `approved_by` FK)
15. **`borrow_requests`** (`id` PK, `request_no` UNIQUE, `employee_id` FK, `reason`, `needed_date`, `expected_return_date`, `status` ENUM, `reviewed_by` FK, `reviewed_at`, `review_note`, `cancel_reason`, `cancelled_by` FK, `cancelled_at`, `created_by` FK)
16. **`borrow_items`** (`id` PK, `borrow_request_id` FK, `asset_id` FK, `handed_over_at`, `handed_over_by` FK, `returned_at`, `received_by` FK, `return_condition`, UNIQUE `(borrow_request_id, asset_id)`)
17. **`consumables`** (`id` PK, `code` UNIQUE, `name`, `category`, `unit`, `quantity_on_hand` CHECK `>= 0`, `reorder_level`, `is_active`)
18. **`requisition_requests`** (`id` PK, `request_no` UNIQUE, `employee_id` FK, `reason`, `status` ENUM, `reviewed_by` FK, `reviewed_at`, `review_note`, `cancel_reason`, `cancelled_by` FK, `cancelled_at`, `issued_by` FK, `issued_at`, `created_by` FK)
19. **`requisition_items`** (`id` PK, `requisition_request_id` FK, `consumable_id` FK, `quantity_requested`, `quantity_issued`, UNIQUE `(requisition_request_id, consumable_id)`)
20. **`consumable_transactions`** (`id` PK, `consumable_id` FK, `type` ENUM `IN|OUT|ADJUST`, `quantity`, `balance_after`, `pack_count`, `pack_size`, `requisition_item_id` FK, `note`, `created_by` FK, `created_at`)
21. **`vendors`** (`id` PK, `name` UNIQUE, `contact`, `is_active`) — ร้าน/ศูนย์ซ่อมภายนอก
22. **`repair_requests`** (`id` PK, `repair_no` UNIQUE, `asset_id` FK, `reported_by_employee_id` FK, `reported_at`, `symptom`, `urgency` ENUM `low|normal|high|critical`, `repair_type` ENUM `in_house|external`, `status` ENUM, `assigned_to` FK, `vendor_id` FK, `cost` DECIMAL(12,2), `completed_at`, `result_detail`)
23. **`repair_records`** (`id` PK, `repair_request_id` FK, `status`, `detail`, `cost`, `recorded_by` FK, `recorded_at`) — Timeline ของงานซ่อม
24. **`import_batches`** (`id` PK, `type`, `filename`, `total_rows`, `success_rows`, `failed_rows`, `errors` JSON, `created_by` FK, `created_at`) — ประวัติการนำเข้า Excel
25. **`settings`** (`key` PK, `value`, `description`) — ค่าตั้งระบบ และแถวล็อกสำหรับออกเลขที่เอกสาร (`sequence_lock_*`)
26. **`handover_documents`** (`id` PK, `doc_no` UNIQUE เช่น `HO-2026-0001`, `doc_type` ENUM `assignment|borrow`, `assignment_id` UNIQUE FK, `borrow_request_id` UNIQUE FK, `issued_by` FK, `issued_at`) — ใบส่งมอบ อ้างอิงการมอบหมายหรือใบยืมอย่างใดอย่างหนึ่ง
27. **`repair_photos`** (`id` PK, `repair_request_id` FK, `mime_type`, `data` MEDIUMBLOB, `created_at`) — รูปอาการเสีย เก็บในฐานข้อมูลเพื่อให้สำรองข้อมูลได้ครบในไฟล์เดียว

*หมายเหตุ:* ในฐานข้อมูลจริงจะเห็น 28 ตาราง เพราะ Knex สร้าง `knex_migrations` และ `knex_migrations_lock` ไว้จดว่ารัน migration ใดแล้ว

**เวลา:** ฐานข้อมูลเก็บเวลาเป็น UTC ทั้งหมด หน้าเว็บและรายงานแปลงเป็นเวลาไทย (`APP_TIMEZONE`)

