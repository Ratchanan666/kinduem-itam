# Test Cases และผลการทดสอบระบบ
## ระบบบริหารทรัพย์สิน IT — KINDUEM CO., LTD.

ชุดทดสอบอัตโนมัติรันด้วย **Vitest + Supertest** เชื่อมต่อกับฐานข้อมูล **MySQL จริง (ทดสอบแล้วทั้ง 8.0.46 และ 8.4.2)** (`npm --prefix backend test`) รวมทั้งหมด **9 Test Suites (62 Test Cases)** ผ่านทั้งหมด 100%

---

## สรุปชุดการทดสอบและผลลัพธ์

| รหัสชุดทดสอบ | ไฟล์ทดสอบ | หัวข้อที่ตรวจสอบ | จำนวนข้อ | ผลลัพธ์ |
|---|---|---|---|---|
| **TS-01** | `tests/auth.guard.test.ts` | การป้องกัน Route ที่ไม่มี Token, Token ไม่ถูกต้อง, Zod Validation, 404 Handler | 5 | **PASSED** |
| **TS-02** | `tests/auth.integration.test.ts` | Login, HttpOnly Refresh Cookie, Token Rotation & Reuse Detection, ระงับบัญชีมีผลทันที, เปลี่ยนรหัสผ่าน, Account Lockout หลังผิดซ้ำ, DB Constraints (`uq_asset_open`, `chk_consumable_qty`) | 9 | **PASSED** |
| **TS-03** | `tests/people.integration.test.ts` | Backend RBAC ทั้ง 5 บทบาทบน Users/Employees, ป้องกันรหัสพนักงานและอีเมลซ้ำ, SQL LIKE Wildcard Escaping (`%`), ห้ามลาออกขณะถือทรัพย์สิน, ลาออกแล้วระงับบัญชีอัตโนมัติ, ห้ามระงับ/ลดสิทธิ์ตนเอง, นำเข้า Excel (Preview + Commit + ป้องกันซ้ำ + สร้างแผนกใหม่), Audit Logs | 19 | **PASSED** |
| **TS-04** | `tests/asset.integration.test.ts` | สร้างรหัสทรัพย์สิน/Barcode อัตโนมัติไม่ซ้ำ, ป้องกัน Serial/Asset ID ซ้ำ, ซ่อนราคาซื้อ (`purchasePrice`) จาก IT Support/Employee/Purchasing และรักษาค่าราคาเดิมเมื่อ IT Support แก้ไขข้อมูล, แยกข้อมูลพนักงาน (`asset.read_own`), มอบหมาย/รับคืนใน Transaction, สแกนและพิมพ์ Barcode, ป้องกันปลดระวางขณะมีผู้ถือครอง และห้ามแก้ไขหลังปลดระวาง | 4 | **PASSED** |
| **TS-05** | `tests/requests_inventory.integration.test.ts` | รับวัสดุเข้าแบบกล่องเป็นหน่วยย่อย (`1 กล่อง × 100 = 100 ชิ้น` -> เบิกจริง `20` -> คงเหลือ `80`), ป้องกันเบิกเกินยอดคงเหลือและป้องกัน Race/Depletion ตอนจ่ายจริง (`409`), ป้องกัน Employee และ IT Support อนุมัติคำขอ, ป้องกันการอนุมัติคำขอตนเอง, ล็อกแถวทรัพย์สินตอนส่งมอบยืม (`FOR UPDATE`), ป้องกันยืมอุปกรณ์ที่ไม่พร้อมใช้งาน | 2 | **PASSED** |
| **TS-06** | `tests/repair.integration.test.ts` | แจ้งซ่อมเฉพาะอุปกรณ์ที่พนักงานถือครอง, ป้องกันแจ้งซ่อมซ้ำขณะเปิดงาน, ซ่อมภายในและส่งซ่อมภายนอก (บังคับระบุร้านซ่อม), บันทึกประวัติ `repair_records` ทุกขั้นตอน, ซิงค์สถานะทรัพย์สินอัตโนมัติ, ซ่อนค่าซ่อม (`cost`) ตามสิทธิ์, กรณีซ่อมไม่ได้ (`unrepairable`) ไม่ปลดระวางอัตโนมัติแต่ตั้งสถานะรอประเมิน | 1 | **PASSED** |
| **TS-07** | `tests/analytics.integration.test.ts` | Dashboard แยกข้อมูลตามบทบาทและไม่รั่วไหลมูลค่าการเงิน, รายงานทั้ง JSON / Excel (`.xlsx` ตรวจอ่านกลับด้วย ExcelJS) / PDF (`.pdf` ภาษาไทย), ตัดคอลัมน์ราคา/ค่าซ่อมตามสิทธิ์, คำนวณค่าเสื่อมราคา, ประวัติค่าใช้จ่ายรายปี, จำกัดรายงานการเงินเฉพาะ Admin และ Finance, จำกัดหน้า Settings และ Audit Logs เฉพาะ Admin | 6 | **PASSED** |
| **TS-08** | `tests/regression.integration.test.ts` | บั๊กที่พบจากการตรวจโค้ดทั้งระบบ: วันที่ที่ไม่มีจริง, สถานะทรัพย์สินที่คืนระหว่างซ่อม/ซ่อมไม่ได้, ห้ามเปลี่ยนสถานะขณะใบซ่อมยังเปิด, ผู้รับผิดชอบงานซ่อมเริ่มต้น, แก้ไขทรัพย์สินที่หมวดถูกปิดใช้, เวลาในฐานข้อมูลเป็น UTC, ส่งคำขอพร้อมกัน 8 รายการ, ใช้ refresh token ซ้ำพร้อมกัน, ยกเลิกคำขอที่อนุมัติแล้วพร้อมเหตุผลและประวัติ, ค้นหาพนักงานเกิน 100 คน | 13 | **PASSED** |
| **TS-09** | `tests/handover.integration.test.ts` | ออกเลขที่ใบส่งมอบไม่ซ้ำและพิมพ์ซ้ำได้เลขเดิม, ออกใบยืมได้หลังส่งมอบแล้วเท่านั้น, จำกัดสิทธิ์เฉพาะ Admin และ IT Support | 3 | **PASSED** |

---

## วิธีรันชุดทดสอบซ้ำ
```bash
cd backend
npm run typecheck
npm test
```

