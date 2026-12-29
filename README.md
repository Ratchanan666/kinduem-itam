# KINDUEM – IT Asset Management System
ระบบบริหารทรัพย์สิน IT สำหรับสำนักงานใหญ่ **บริษัท กินดื่ม จำกัด (KINDUEM CO., LTD.)**

## โมดูลที่พัฒนาครบถ้วน
1. **Authentication & RBAC** — JWT Access Token + HttpOnly Refresh Token Rotation, Account Lockout, ตรวจสอบสิทธิ์ระดับ Endpoint ทั้ง 5 บทบาท (Admin, IT Support, Employee, Finance, Purchasing)
2. **User Management** — สร้าง/แก้ไขผู้ใช้ กำหนดบทบาท ผูกพนักงาน รีเซ็ตรหัสผ่าน ระงับบัญชีมีผลทันที
3. **Personnel Management** — จัดการพนักงาน แผนก และนำเข้าจากไฟล์ Excel ของ HR (ตรวจสอบก่อนนำเข้า + ป้องกันข้อมูลซ้ำ)
4. **IT Asset Management & Life Cycle** — ทะเบียนทรัพย์สิน มอบหมาย/รับคืน แยกวันหมดประกันออกจากอายุการใช้งาน แจ้งเตือนตรวจสภาพ และบันทึกการปลดระวาง
5. **Barcode Management** — สร้าง Barcode Code 128 และ QR Code อัตโนมัติ พิมพ์สติกเกอร์เดี่ยว/กลุ่ม และสแกนผ่าน USB Scanner หรือกล้อง
6. **Consumable Inventory** — จัดเก็บวัสดุสิ้นเปลืองเป็นหน่วยย่อย (รับเข้าเป็นกล่อง/แพ็กหรือหน่วยย่อย) พร้อมสมุดคุมยอด (Stock Ledger)
7. **Borrowing & Requisition** — แยกกระบวนการขอยืม–คืนทรัพย์สิน กับการขอเบิกวัสดุสิ้นเปลือง ป้องกันการอนุมัติตนเอง ล็อกแถวข้อมูลด้วย Transaction
8. **Repair & Maintenance** — แจ้งซ่อมภายใน (In-house) และส่งซ่อมภายนอก (External) ระบุความเร่งด่วนและแนบรูปได้ พร้อมบันทึก Timeline ประวัติการซ่อมทุกขั้นตอน
9. **Dashboard, Reporting & Settings** — Dashboard ตามบทบาท ส่งออกรายงาน Excel (`.xlsx`) และ PDF (`.pdf` รองรับภาษาไทย) ตั้งค่าเกณฑ์แจ้งเตือน ข้อมูลหลัก และตรวจสอบ Audit Logs

## โครงสร้างโปรเจกต์
- `backend/` — Node.js + Express + TypeScript + Knex + MySQL 8 (`src/{config,db,middleware,routes,controllers,services,utils}`, `tests/`)
- `frontend/` — React + TypeScript + Vite + Tailwind CSS (`src/{components,lib,pages}`)
- `docs/` — เอกสารสถาปัตยกรรม, ER Diagram, REST API, คู่มือติดตั้ง/สำรองฐานข้อมูล, คู่มือผู้ใช้งาน และรายงานผลการทดสอบ
- `docker-compose.yml`, `backend/Dockerfile`, `frontend/Dockerfile` — เตรียมพร้อมสำหรับการย้ายระบบขึ้นเซิร์ฟเวอร์ปลายทาง

## วิธีรันระบบบนเครื่อง (Local MySQL)
> เปิดบนเครื่องใหม่ครั้งแรก หรือจะใช้ GitHub ร่วมกับเพื่อน ให้อ่าน **`docs/setup_and_github_guide.md`**

```powershell
# 1. เตรียมฐานข้อมูลและข้อมูลตัวอย่างสำหรับทดสอบ (ทำครั้งแรก)
cd backend
npm ci
copy .env.example .env   # แล้วแก้ DB_PASSWORD, JWT_ACCESS_SECRET, SEED_ADMIN_PASSWORD
npm run db:migrate
npm run db:seed
npm run db:seed:demo   # (ทางเลือก) สร้างข้อมูลตัวอย่างและบัญชีทดสอบทั้ง 5 บทบาท

# 2. รัน Backend (พอร์ต 4000)
npm run dev

# 3. เปิดอีกหน้าต่าง รัน Frontend (พอร์ต 5173)
cd ..\frontend
npm ci   # ครั้งแรกเท่านั้น
npm run dev
```
เปิดเบราว์เซอร์ที่ `http://localhost:5173`

## เอกสารประกอบทั้งหมด
- คู่มือเปิดบนเครื่องใหม่และใช้ GitHub: `docs/setup_and_github_guide.md`
- สถาปัตยกรรมและ ER Diagram: `docs/architecture_and_er.md`
- REST API Documentation: `docs/api_documentation.md`
- คู่มือการติดตั้งและสำรอง/กู้คืนฐานข้อมูล: `docs/installation_and_backup_manual.md`
- คู่มือการใช้งานระบบ (ครบ 5 บทบาท): `docs/user_manual.md`
- Test Cases และผลการทดสอบ: `docs/test_cases_and_results.md`
