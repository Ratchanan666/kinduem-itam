# Phase 1: System Analysis – IT Asset Management (KINDUEM)

โฟลเดอร์โปรเจกต์ `pj_kin` ว่างเปล่า จึงไม่มีโค้ดเดิมที่ต้องระวังการเขียนทับ

## 1. Architecture

```mermaid
flowchart LR
  U[Browser: Desktop/Tablet/Mobile] -->|HTTPS| RP[Reverse Proxy - เลือกภายหลัง]
  RP --> FE[Frontend: React+Vite static build]
  RP -->|/api| BE[Backend: Express + TypeScript]
  BE --> MW[Middleware: auth, RBAC, validation, rate-limit, error]
  MW --> R[Routes] --> C[Controllers] --> S[Services - transaction/business rules] --> DB[(MySQL 8)]
  S --> AL[audit_logs]
```

- **Backend layers**: routes → controllers (HTTP เท่านั้น) → services (กฎธุรกิจ + transaction) → repositories/SQL แบบ parameterized (ป้องกัน SQL Injection).
- **Query layer**: `mysql2` + parameterized queries (หรือ Knex สำหรับ migration/seed). แนะนำ Knex เพราะมี migration/seed ในตัว.
- **Auth**: JWT access token สั้น (15 นาที) + refresh token ใน httpOnly cookie (SameSite=Strict), bcrypt/argon2 hash, rate limit ที่ login, lock หลังล็อกอินผิดซ้ำ.
- **Validation**: Zod ทั้ง Frontend และ Backend (แชร์ schema ได้).
- **Excel/PDF**: `exceljs` (import/export), `pdfkit` หรือ `pdfmake` (ต้องรองรับฟอนต์ไทย เช่น Sarabun). Barcode: Code128 ด้วย `jsbarcode` (label) และสแกนด้วย scanner แบบ keyboard-wedge + กล้องมือถือ (`@zxing/browser`).
- **Deployment**: Docker Compose (mysql, backend, frontend/nginx-หรือ-ตัวอื่นตามปลายทาง) – ยังไม่ล็อก web server จนกว่าจะทราบ environment.

## 2. Modules และ Role Matrix

| Module | Admin | IT Support | Employee | Finance | Purchasing |
|---|---|---|---|---|---|
| Dashboard | ทั้งหมด | ปฏิบัติการ | ของตนเอง | มูลค่า/ซ่อม | ชำรุด/เสื่อม |
| Assets (CRUD) | ✔ | ✔ (ไม่ลบ/ไม่ปลดระวางถาวรตามกำหนด) | ดูเฉพาะที่ครอบครอง | ดู (+ราคา) | ดูรายการชำรุด |
| ราคา/ต้นทุน | ✔ | ✘ (ถามยืนยัน) | ✘ | ✔ | ✘ |
| Personnel | ✔ | ดู | ✘ | ✘ | ✘ |
| Borrow/Requisition | อนุมัติ | ตรวจ/ส่งมอบ/รับคืน | ส่ง/ดูของตน | ✘ | ดูความต้องการ |
| Consumables | ✔ | ✔ | ดูรายการเพื่อเบิก | ✘ | ดู |
| Repairs | ✔ | ✔ | แจ้ง/ดูของตน | ดูค่าใช้จ่าย | ดูชำรุด |
| Reports | ✔ | ที่เกี่ยวข้อง | ✘ | มูลค่า/ซ่อม | ชำรุด/ทดแทน |
| Users/Roles/Settings | ✔ | ✘ | ✘ | ✘ | ✘ |

กฎข้ามบทบาท: ผู้ขอไม่สามารถอนุมัติคำขอของตนเอง (เช็กที่ service), Employee query ถูกบังคับ `employee_id = ตัวเอง` ที่ backend, สิทธิ์เก็บเป็น `roles`/`permissions`/`role_permissions` และตรวจ per-endpoint ด้วย `requirePermission('asset.read')`.

## 3. Database (ER)

```mermaid
erDiagram
  roles ||--o{ users : has
  roles }o--o{ permissions : role_permissions
  employees ||--o| users : account
  departments ||--o{ employees : has
  departments ||--o{ assets : owns
  asset_categories ||--o{ assets : classifies
  assets ||--o{ asset_assignments : history
  employees ||--o{ asset_assignments : holds
  assets ||--o{ asset_status_history : tracks
  employees ||--o{ borrow_requests : requests
  borrow_requests ||--|{ borrow_items : contains
  assets ||--o{ borrow_items : lent
  employees ||--o{ requisition_requests : requests
  requisition_requests ||--|{ requisition_items : contains
  consumables ||--o{ requisition_items : requested
  consumables ||--o{ consumable_transactions : ledger
  assets ||--o{ repair_requests : reported
  repair_requests ||--o{ repair_records : progress
  assets ||--o| asset_disposals : retired
  users ||--o{ audit_logs : acts
```

ตารางเพิ่มเติม: `asset_status_history`, `import_batches` (log การนำเข้า Excel), `locations`, `vendors` (ร้านซ่อม), `settings`, `refresh_tokens`.

**การออกแบบสำคัญเพื่อความถูกต้อง**
- `assets.asset_code` UNIQUE (barcode = asset_code, Code128), `serial_number` UNIQUE (nullable), `employees.employee_code` UNIQUE.
- ทรัพย์สิน: เงินเก็บ `DECIMAL(12,2)`; สถานะเป็น ENUM/lookup (available, in_use, borrowed, repairing, retired, lost); `useful_life_months` แยกจาก `warranty_end_date`; วันครบอายุ = purchase_date + useful_life (คำนวณ ไม่เก็บซ้ำ).
- ผู้ครอบครองปัจจุบัน: derive จาก `asset_assignments` ที่ `returned_at IS NULL` + unique index ผ่าน generated column กันครอบครองซ้อน 2 คน (cache `current_employee_id` บน assets อัปเดตใน transaction เดียวกัน).
- การยืม: `SELECT ... FOR UPDATE` บนแถวทรัพย์สิน ตรวจ `status='available'` ก่อนส่งมอบ.
- วัสดุ: เก็บเป็นหน่วยย่อย (เช่น ชิ้น) พร้อม `pack_size` ตอนรับเข้า; `consumable_transactions` เป็น ledger (IN/OUT/ADJUST) และ `consumables.quantity_on_hand` CHECK (>= 0), ตัดยอดด้วย `UPDATE ... WHERE qty >= ?` ใน transaction.
- `audit_logs`: user, action, entity, entity_id, old/new JSON, IP, เวลา (append-only; ไม่มี API แก้/ลบ).
- ใช้ soft-delete / ปลดระวาง แทน hard delete สำหรับทรัพย์สินและพนักงาน.

## 4. User Flow หลัก

- **ยืม**: Employee ส่งคำขอ → (Admin อนุมัติ/ปฏิเสธ) → IT Support ส่งมอบ (assignment + สถานะ borrowed) → รับคืน (ตรวจสภาพ → available).
- **เบิก**: Employee ส่งคำขอ → Admin อนุมัติ → IT Support ระบุจำนวนจ่ายจริง → ตัดสต็อก + ledger.
- **ซ่อม**: Employee/IT แจ้ง → รอตรวจสอบ → กำลังซ่อม | ส่งซ่อมภายนอก → ซ่อมเสร็จ | ซ่อมไม่ได้ (→ เสนอปลดระวาง; ไม่อัตโนมัติ).
- **Life cycle**: รับเข้า → assign → ใช้งาน → แจ้งเตือนใกล้ครบอายุ/ประกัน (IT ตรวจ) → ปลดระวางโดยผู้มีสิทธิ์พร้อมเหตุผล.

## 5. โครงสร้างโปรเจกต์ที่เสนอ

```
pj_kin/
  backend/ (src/{config,routes,controllers,services,repositories,middleware,validators,utils}, migrations/, seeds/, tests/)
  frontend/ (src/{api,components,features,pages,hooks,routes,lib})
  docs/ (api, er, architecture, manuals, test-report)
  docker-compose.yml, .env.example, README.md
```

## 6. แผนพัฒนา (ทีละโมดูล พร้อมทดสอบ)
0. Setup (repo, Docker, MySQL, lint) → 1. DB schema+migration+seed (RBAC) → 2. Auth → 3. Users → 4. Personnel+Excel import → 5. Assets → 6. Barcode → 7. Consumables → 8. Borrow/Requisition → 9. Repairs → 10. Life cycle → 11. Dashboard/Reports → 12. Test, Deploy, คู่มือ.

## 7. คำถามที่ต้องตัดสินใจก่อนเริ่มโค้ด
ดูในข้อความตอบกลับแชท
