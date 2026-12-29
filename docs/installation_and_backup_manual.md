# คู่มือการติดตั้ง การเตรียม Production และการสำรอง/กู้คืนฐานข้อมูล
## ระบบบริหารทรัพย์สิน IT — บริษัท กินดื่ม จำกัด (KINDUEM CO., LTD.)

เอกสารนี้ครอบคลุมทั้งการติดตั้งแบบ **Native (Windows Server / Linux Server โดยไม่ใช้ Docker)** และการติดตั้งผ่าน **Docker Compose** โดยไม่ผูกติดกับ Web Server ตัวใดตัวหนึ่งล่วงหน้า

---

## 1. ความต้องการของระบบ (Prerequisites)
- **Node.js** เวอร์ชัน 22 LTS (22.13 ขึ้นไป)
- **MySQL Server** เวอร์ชัน 8.0 หรือ 8.4 (กำหนด Character Set เป็น `utf8mb4` และ Collation `utf8mb4_unicode_ci`)
- รายงาน PDF ภาษาไทยใช้ฟอนต์ Sarabun ที่มากับโปรเจกต์ (`backend/assets/fonts`) ไม่ต้องติดตั้งเพิ่ม ถ้าต้องการฟอนต์อื่นให้กำหนด `PDF_FONT_REGULAR` และ `PDF_FONT_BOLD` ใน `.env`

---

## 2. ขั้นตอนการติดตั้งและรันระบบ (Development / Native Server)

### 2.1 เตรียมฐานข้อมูล MySQL
เข้าสู่ MySQL ด้วยสิทธิ์ผู้ดูแลแล้วรันคำสั่ง:
```sql
CREATE DATABASE kinduem_itam CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'kinduem'@'localhost' IDENTIFIED BY 'ตั้งรหัสผ่านที่ปลอดภัย';
GRANT ALL PRIVILEGES ON kinduem_itam.* TO 'kinduem'@'localhost';
FLUSH PRIVILEGES;
```

### 2.2 ตั้งค่าและเตรียม Backend
```bash
cd backend
cp .env.example .env
```
แก้ไขค่าใน `backend/.env`:
- `NODE_ENV=production` (เมื่อขึ้นเซิร์ฟเวอร์จริง) หรือ `development`
- `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`
- `JWT_ACCESS_SECRET` — สร้างค่าสุ่มความยาวสูงด้วยคำสั่ง:
  `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
- `COOKIE_SECURE=true` (เมื่อใช้งานผ่าน HTTPS บน Production)
- `CORS_ORIGIN=https://itam.kinduem.co.th` (โดเมนจริงของระบบ)
- `SEED_ADMIN_USERNAME=admin` และ `SEED_ADMIN_PASSWORD=<รหัสผ่านเริ่มต้น>`

ติดตั้งแพ็กเกจ รัน Migration และ Seed ข้อมูลพื้นฐาน:
```bash
npm ci
npm run db:migrate
npm run db:seed
```
*(ทางเลือกสำหรับเครื่องทดสอบ/UAT เท่านั้น)* หากต้องการข้อมูลตัวอย่างครบทุกบทบาทเพื่อทดสอบระบบ:
```bash
npm run db:seed:demo
```

Build และรัน Production Backend:
```bash
npm run build
npm start
```
*(บน Windows Server แนะนำให้รันผ่าน PM2 / NSSM Service และบน Linux Server แนะนำ `systemd` service)*

### 2.3 Build Frontend สำหรับ Production
```bash
cd frontend
npm ci
npm run build
```
จะได้ไฟล์ Static Web อยู่ใน `frontend/dist/` พร้อมนำไปวางหลัง Reverse Proxy ขององค์กร (เช่น IIS + URL Rewrite/ARR บน Windows Server หรือ Nginx / Caddy / Apache บน Linux Server) โดยกำหนดให้:
1. เส้นทาง `/api/*` ส่งต่อไปยัง Backend (`http://127.0.0.1:4000`)
2. เส้นทางอื่น ๆ ชี้ไปที่ `frontend/dist` และมี SPA Fallback ไปที่ `index.html`

---

## 3. การติดตั้งด้วย Docker Compose (ทางเลือกเมื่อต้องการย้ายระบบ)
1. คัดลอก `.env.example` ที่รากโปรเจกต์เป็น `.env` และกำหนดรหัสผ่านทั้งหมดให้ปลอดภัย
2. รันคำสั่ง:
   ```bash
   docker compose up -d --build
   docker compose exec backend npm run db:seed
   ```
3. เปิด `http://localhost:8080` (MySQL ใน Docker เปิดที่พอร์ต 3307 ของเครื่อง เพื่อไม่ชนกับ MySQL ที่ติดตั้งไว้)

---

## 4. คู่มือการสำรองและกู้คืนฐานข้อมูล (Database Backup & Restore)

### 4.1 การสำรองฐานข้อมูล (Backup ด้วย `mysqldump`)
ใช้ `--single-transaction` เพื่อให้ได้ข้อมูลที่สอดคล้องกัน (Consistent Snapshot) ของ InnoDB โดยไม่บล็อกการใช้งาน:

**บน Windows PowerShell:**
```powershell
$stamp = Get-Date -Format "yyyyMMdd_HHmmss"
& "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysqldump.exe" `
  -u kinduem -p --single-transaction --routines --triggers `
  --default-character-set=utf8mb4 kinduem_itam `
  --result-file="D:\Backups\kinduem_itam_$stamp.sql"
```

**บน Linux Bash:**
```bash
STAMP=$(date +%Y%m%d_%H%M%S)
mysqldump -u kinduem -p --single-transaction --routines --triggers \
  --default-character-set=utf8mb4 kinduem_itam \
  | gzip > /var/backups/kinduem_itam_${STAMP}.sql.gz
```

**ข้อแนะนำการตั้งเวลาสำรองอัตโนมัติ:**
- ตั้ง Windows Task Scheduler หรือ Linux `cron` สำรองข้อมูลทุกวันเวลา 01:00 น.
- เก็บสำเนาไว้นอกเครื่องเซิร์ฟเวอร์หลัก (Off-site / Cloud Storage) อย่างน้อย 30 วัน และทดสอบกู้คืนลงเครื่องทดสอบเดือนละ 1 ครั้ง

### 4.2 การกู้คืนฐานข้อมูล (Restore)
1. หยุดบริการ Backend ชั่วคราวเพื่อป้องกันการเขียนข้อมูลแทรกระหว่างกู้คืน
2. รันคำสั่งนำเข้าไฟล์สำรอง:

**บน Windows PowerShell:**
```powershell
& "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe" `
  -u kinduem -p --default-character-set=utf8mb4 kinduem_itam `
  -e "SOURCE D:/Backups/kinduem_itam_20261228_010000.sql"
```

**บน Linux Bash:**
```bash
gunzip < /var/backups/kinduem_itam_20261228_010000.sql.gz \
  | mysql -u kinduem -p --default-character-set=utf8mb4 kinduem_itam
```
3. รัน `npm run db:migrate` ใน `backend` เพื่อตรวจสอบว่าโครงสร้างตารางตรงกับโค้ดเวอร์ชันปัจจุบัน แล้วเปิดบริการ Backend ตามปกติ

