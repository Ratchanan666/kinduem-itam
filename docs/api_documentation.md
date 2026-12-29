# REST API Documentation
## ระบบบริหารทรัพย์สิน IT — KINDUEM CO., LTD.

Base URL: `/api`
รูปแบบการยืนยันตัวตน: `Authorization: Bearer <accessToken>` (อายุ 15 นาที) คู่กับ `refresh_token` ใน `HttpOnly` Cookie (`SameSite=Strict`)

---

## 1. Authentication (`/api/auth`)
| Method | Path | สิทธิ์ | รายละเอียด |
|---|---|---|---|
| `POST` | `/api/auth/login` | Public (Rate-limited) | รับ `{ username, password }` คืน `{ accessToken, user }` + ตั้ง `refresh_token` cookie |
| `POST` | `/api/auth/refresh` | Cookie | หมุนเวียน refresh token (ตรวจจับ token reuse) และคืน `accessToken` ใหม่ |
| `POST` | `/api/auth/logout` | Public/Auth | เพิกถอน refresh token และล้าง cookie |
| `GET` | `/api/auth/me` | Authenticated | คืนข้อมูลผู้ใช้ บทบาท พนักงานที่ผูก และรายการ `permissions` ล่าสุดจาก DB |
| `GET/PUT` | `/api/auth/profile` | Authenticated | ดูข้อมูลพนักงานของตนเอง และแก้ไข `{ email, phone }` เท่านั้น |
| `POST` | `/api/auth/change-password` | Authenticated | รับ `{ currentPassword, newPassword }` เปลี่ยนรหัสผ่านและเพิกถอนเซสชันเดิมทั้งหมด |

## 2. User Management (`/api/users`)
| Method | Path | สิทธิ์ | รายละเอียด |
|---|---|---|---|
| `GET` | `/api/users` | `user.manage` | ค้นหา/กรองรายการบัญชีผู้ใช้งานพร้อมแบ่งหน้า |
| `GET` | `/api/users/roles` | `user.manage` | ดึงรายการบทบาททั้ง 5 ประเภท |
| `POST` | `/api/users` | `user.manage` | สร้างบัญชีผู้ใช้ `{ username, password, roleId, employeeId?, mustChangePassword? }` |
| `PATCH` | `/api/users/:id` | `user.manage` | เปลี่ยนบทบาท ผูกพนักงาน หรือเปิด/ระงับบัญชี (มีผลทันที) |
| `POST` | `/api/users/:id/reset-password` | `user.manage` | รีเซ็ตรหัสผ่านและปลดล็อกบัญชี |

## 3. Personnel & Departments (`/api/employees`, `/api/departments`)
| Method | Path | สิทธิ์ | รายละเอียด |
|---|---|---|---|
| `GET` | `/api/employees` | `employee.read` | รายชื่อพนักงาน ค้นหา/กรองตามแผนก สถานะ และการมีบัญชีผู้ใช้ (`hasAccount=true\|false`) |
| `GET` | `/api/employees/:id` | `employee.read` | ข้อมูลพนักงานรายบุคคล |
| `POST` | `/api/employees` | `employee.manage` | เพิ่มพนักงานใหม่ |
| `PUT` | `/api/employees/:id` | `employee.manage` | แก้ไขพนักงาน (ถ้าเปลี่ยนเป็น `resigned` ต้องไม่ถือทรัพย์สิน และระงับบัญชีอัตโนมัติ) |
| `GET` | `/api/employees/import/template` | `employee.manage` | ดาวน์โหลดไฟล์แม่แบบ Excel (`.xlsx`) |
| `POST` | `/api/employees/import?commit=false\|true` | `employee.manage` | ตรวจสอบข้อมูล Excel รายแถว (`commit=false`) และนำเข้าจริง (`commit=true`) |
| `GET` | `/api/departments` | `employee.read\|asset.read\|user.manage` | รายชื่อแผนกที่เปิดใช้งาน |
| `POST` | `/api/departments` | `employee.manage` | สร้างแผนกใหม่ |

## 4. IT Assets, Barcode & Life Cycle (`/api/assets`)
*หมายเหตุ:* ฟิลด์ `purchasePrice` จะถูกตัดออกจาก JSON Response โดยอัตโนมัติหากผู้เรียกไม่มีสิทธิ์ `asset.price.read` (เฉพาะ Admin และ Finance เท่านั้นที่เห็น) และพนักงานทั่วไป (`asset.read_own`) จะเห็นเฉพาะทรัพย์สินที่ตนเองถือครอง

| Method | Path | สิทธิ์ | รายละเอียด |
|---|---|---|---|
| `GET` | `/api/assets` | `asset.read\|asset.read_own` | ค้นหา/กรองทรัพย์สิน (รวมตัวกรอง `lifecycle`: `near_warranty`, `expired_warranty`, `near_eol`, `past_eol`, `unrepairable`) |
| `GET` | `/api/assets/borrowable` | `borrow.request\|asset.read` | รายการอุปกรณ์ที่สถานะ `available` สำหรับเลือกยืม (ไม่มีข้อมูลราคา/ผู้ถือครอง) |
| `GET` | `/api/assets/:id` | `asset.read\|asset.read_own` | รายละเอียดทรัพย์สิน + ประวัติการครอบครอง + ประวัติสถานะ + ประวัติซ่อม + ข้อมูลปลดระวาง |
| `GET` | `/api/assets/scan/:code` | `barcode.manage\|asset.read\|asset.read_own` | ค้นหาทรัพย์สินจากการสแกน Barcode (`asset_code`) |
| `POST` | `/api/assets/barcodes` | `barcode.manage` | รับ `{ assetIds }` คืนข้อมูลสำหรับพิมพ์สติกเกอร์ Barcode แบบกลุ่ม |
| `POST` | `/api/assets` | `asset.manage` | รับทรัพย์สินเข้าระบบ (สร้างรหัส `CAT-YYYY-NNNN` อัตโนมัติหากไม่ระบุ) |
| `PUT` | `/api/assets/:id` | `asset.manage` | แก้ไขข้อมูลทรัพย์สิน |
| `POST` | `/api/assets/:id/assign` | `asset.manage` | มอบหมายผู้ครอบครองประจำตำแหน่ง (`SELECT ... FOR UPDATE`) |
| `POST` | `/api/assets/:id/return` | `asset.manage` | รับคืนทรัพย์สินประจำตำแหน่งเข้าคลัง |
| `POST` | `/api/assets/:id/status` | `asset.manage` | ปรับสถานะ (`available`, `repairing`, `lost`) และสถานที่ตั้ง (เปลี่ยนเป็น `available`/`lost` ไม่ได้ถ้ามีใบซ่อมค้าง คืน `409`) |
| `POST` | `/api/assets/:id/dispose` | `lifecycle.manage` | บันทึกประเมินสภาพและปลดระวางทรัพย์สิน (`retired`) |
| `GET/POST/PATCH` | `/api/assets/categories`, `/api/assets/locations` | `asset.*\|setting.manage` | จัดการหมวดหมู่ทรัพย์สินและสถานที่ตั้ง |

## 5. Consumable Inventory (`/api/consumables`)
| Method | Path | สิทธิ์ | รายละเอียด |
|---|---|---|---|
| `GET` | `/api/consumables` | `consumable.read` | รายการวัสดุสิ้นเปลือง ยอดรับเข้าสะสม เบิกสะสม และคงเหลือเป็นหน่วยย่อย |
| `GET` | `/api/consumables/:id/transactions` | `consumable.manage\|requisition.read_all` | สมุดบัญชีคุมยอดวัสดุ (`IN`, `OUT`, `ADJUST`) |
| `POST` | `/api/consumables` | `consumable.manage` | เพิ่มรายการวัสดุใหม่ (รองรับยอดเริ่มต้นแบบกล่อง × หน่วยต่อกล่อง) |
| `PUT` | `/api/consumables/:id` | `consumable.manage` | แก้ไขข้อมูลวัสดุและจุดแจ้งเตือนขั้นต่ำ |
| `POST` | `/api/consumables/:id/receive` | `consumable.manage` | รับวัสดุเข้าสต็อก (เช่น `packCount: 1, packSize: 100` = `+100` ชิ้น) |
| `POST` | `/api/consumables/:id/adjust` | `consumable.manage` | ปรับปรุงยอดจากการตรวจนับพร้อมเหตุผล (ห้ามติดลบ) |

## 6. Borrowing & Requisition (`/api/borrows`, `/api/requisitions`)
| Method | Path | สิทธิ์ | รายละเอียด |
|---|---|---|---|
| `GET` | `/api/borrows` | `borrow.read_all\|borrow.read_own` | รายการคำขอยืมอุปกรณ์ |
| `POST` | `/api/borrows` | `borrow.request` | ส่งคำขอยืมอุปกรณ์ที่พร้อมใช้งาน |
| `POST` | `/api/borrows/:id/review` | `borrow.approve` | อนุมัติ/ปฏิเสธคำขอยืม (ป้องกันการอนุมัติคำขอตนเอง) |
| `POST` | `/api/borrows/:id/handover` | `borrow.handover` | IT Support บันทึกส่งมอบอุปกรณ์ (ล็อกแถวทรัพย์สิน + เปลี่ยนสถานะเป็น `borrowed`) |
| `POST` | `/api/handover-documents` | `asset.manage` (มอบหมาย) / `borrow.handover` (ยืม) | ออกใบส่งมอบ รับ `{ assignmentId }` หรือ `{ borrowRequestId }` (ออกซ้ำได้เลขที่เดิม) |
| `GET` | `/api/handover-documents/:id` | เหมือนข้อบน | ข้อมูลใบส่งมอบสำหรับดูตัวอย่างและพิมพ์ |
| `POST` | `/api/borrows/:id/return` | `borrow.handover` | IT Support บันทึกรับคืนอุปกรณ์พร้อมระบุสภาพ |
| `POST` | `/api/borrows/:id/cancel` | `borrow.request\|borrow.approve` | ยกเลิกคำขอที่รออนุมัติ หรืออนุมัติแล้วแต่ยังไม่ส่งมอบ รับ `{ reason }` (บังคับเมื่ออนุมัติแล้ว) |
| `GET` | `/api/requisitions` | `requisition.read_all\|requisition.read_own` | รายการคำขอเบิกวัสดุสิ้นเปลือง |
| `POST` | `/api/requisitions` | `requisition.request` | ส่งคำขอเบิกวัสดุ (ตรวจสอบยอดคงเหลือ) |
| `POST` | `/api/requisitions/:id/review` | `requisition.approve` | อนุมัติ/ปฏิเสธคำขอเบิกวัสดุ |
| `POST` | `/api/requisitions/:id/issue` | `requisition.issue` | บันทึกจำนวนจ่ายจริงและตัดสต็อกวัสดุใน Transaction เดียวกัน |
| `POST` | `/api/requisitions/:id/cancel` | `requisition.request\|requisition.approve` | ยกเลิกคำขอที่รออนุมัติ หรืออนุมัติแล้วแต่ยังไม่จ่าย รับ `{ reason }` (บังคับเมื่ออนุมัติแล้ว) |

## 7. Repair & Maintenance (`/api/repairs`)
*หมายเหตุ:* ฟิลด์ `cost` ถูกซ่อนอัตโนมัติหากผู้เรียกไม่มีสิทธิ์ `repair.cost.read`

| Method | Path | สิทธิ์ | รายละเอียด |
|---|---|---|---|
| `GET` | `/api/repairs` | `repair.read_all\|repair.read_own` | รายการแจ้งซ่อม ค้นหา/กรองตามสถานะ ประเภทการซ่อม และความเร่งด่วน (`urgency`) |
| `GET` | `/api/repairs/:id` | `repair.read_all\|repair.read_own` | รายละเอียดใบแจ้งซ่อมและ Timeline ประวัติการซ่อม (`repair_records`) พร้อม `photoIds` |
| `GET` | `/api/repairs/:id/photos/:photoId` | `repair.read_all\|repair.read_own` | ไฟล์รูปอาการเสีย (เห็นเฉพาะผู้ที่มีสิทธิ์ดูใบแจ้งซ่อมนั้น) |
| `POST` | `/api/repairs` | `repair.report` | แจ้งซ่อมอุปกรณ์ (พนักงานแจ้งได้เฉพาะเครื่องที่ตนถือครอง) ระบุ `urgency` (`low/normal/high/critical`) ได้ ส่งเป็น JSON หรือเป็น `multipart/form-data` โดยใส่ข้อมูลเป็น JSON ในช่อง `data` และรูปในช่อง `photos` (JPG/PNG/WebP ไม่เกิน 3 รูป รูปละไม่เกิน 5 MB) |
| `PATCH` | `/api/repairs/:id` | `repair.manage` | คัดแยกประเภท (`in_house`/`external`), เลือกร้านซ่อม, อัปเดตสถานะ/ผลซ่อม/ค่าซ่อม |
| `GET/POST/PATCH` | `/api/repairs/vendors` | `repair.manage\|setting.manage` | จัดการร้านค้า/บริษัทรับซ่อมภายนอก |
| `GET` | `/api/repairs/technicians` | `repair.manage` | รายชื่อเจ้าหน้าที่ IT ผู้ดำเนินการซ่อม |

## 8. Dashboard, Reports & Settings (`/api/dashboard`, `/api/reports`, `/api/settings`)
| Method | Path | สิทธิ์ | รายละเอียด |
|---|---|---|---|
| `GET` | `/api/dashboard` | `dashboard.view` | ข้อมูลภาพรวมตามบทบาทของผู้ใช้ |
| `GET` | `/api/reports/:type` | `report.view` | รายงาน `assets`, `borrows`, `requisitions`, `repairs` รองรับ `format=json\|xlsx\|pdf` ส่วน `depreciation` (ค่าเสื่อมราคา ณ `dateTo`) และ `expenses` (ประวัติค่าใช้จ่าย) ต้องมีสิทธิ์ `report.finance` ด้วย และ `demand` (ความต้องการอุปกรณ์) ต้องมี `asset.read`, `borrow.read_all`, `requisition.read_all`, `consumable.read` ครบ |
| `GET/PUT` | `/api/settings` | `setting.manage` | อ่าน/บันทึกชื่อบริษัทและเกณฑ์วันแจ้งเตือนหมดประกัน/ครบอายุการใช้งาน |
| `GET` | `/api/settings/audit-logs` | `setting.manage` | ตรวจสอบ Audit Logs ของระบบ |

