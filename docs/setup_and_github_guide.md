# คู่มือเปิดโปรเจกต์บนเครื่องใหม่ และทำงานร่วมกันด้วย GitHub

ใช้ได้ทั้งโน้ตบุ๊กที่จะนำไปส่งอาจารย์และเครื่องของเพื่อนในทีม คำสั่งทั้งหมดพิมพ์ใน **PowerShell** หรือ Terminal ของ VS Code

> ถ้า PowerShell แจ้งว่า `npm.ps1 cannot be loaded` ให้พิมพ์ `npm.cmd` แทน `npm` หรือเปลี่ยนไปใช้ Command Prompt

## ส่วนที่ 1: โปรแกรมที่ต้องติดตั้ง

| โปรแกรม | เวอร์ชัน | ตรวจสอบด้วย |
|---|---|---|
| Node.js | 22 LTS (22.13 ขึ้นไป) | `node -v` |
| MySQL Server | 8.0 หรือ 8.4 | เปิด MySQL Workbench แล้วเชื่อมต่อได้ |
| Git | ล่าสุด | `git --version` |

## ส่วนที่ 2: นำโปรเจกต์ขึ้น GitHub (ทำครั้งเดียว บนคอมหลัก)

1. เข้า github.com กด **New repository** ตั้งชื่อ เช่น `kinduem-itam` เลือก **Private** และ **ไม่ต้อง** ติ๊กเพิ่ม README
2. เปิด PowerShell ในโฟลเดอร์ `pj_kin` แล้วรันทีละบรรทัด

```powershell
git config --global user.name "ชื่อของคุณ"
git config --global user.email "อีเมลที่ใช้กับ GitHub"
git init -b main
git add .
git status
```

3. **หยุดตรวจก่อน:** ในรายการของ `git status` ต้องไม่มี `backend/.env` และ `node_modules` (มี `.env.example` ได้ ถูกต้องแล้ว) จากนั้นรันต่อ

```powershell
git commit -m "Initial commit"
git remote add origin https://github.com/<ชื่อผู้ใช้>/kinduem-itam.git
git push -u origin main
```

4. เชิญเพื่อน: หน้า repository > **Settings > Collaborators > Add people** แล้วให้เพื่อนกดรับคำเชิญในอีเมล

## ส่วนที่ 3: เปิดโปรเจกต์บนเครื่องใหม่ (โน้ตบุ๊ก / เครื่องเพื่อน)

### 3.1 ดาวน์โหลดโค้ด
```powershell
git clone https://github.com/<ชื่อผู้ใช้>/kinduem-itam.git
cd kinduem-itam
```

### 3.2 สร้างฐานข้อมูล
เปิด MySQL Workbench เข้าด้วยบัญชี `root` แล้วรัน (เปลี่ยนรหัสผ่านเป็นของตัวเอง)
```sql
CREATE DATABASE kinduem_itam CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'kinduem'@'localhost' IDENTIFIED BY 'ตั้งรหัสผ่านตรงนี้';
GRANT ALL PRIVILEGES ON kinduem_itam.* TO 'kinduem'@'localhost';
```

### 3.3 ตั้งค่า Backend
```powershell
cd backend
npm ci
copy .env.example .env
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```
เปิดไฟล์ `backend/.env` แล้วแก้ 3 ค่า
- `DB_PASSWORD` ใส่รหัสผ่านจากข้อ 3.2
- `JWT_ACCESS_SECRET` วางข้อความยาวที่ได้จากคำสั่งด้านบน
- `SEED_ADMIN_PASSWORD` รหัสผ่านแรกของบัญชี `admin` (อย่างน้อย 8 ตัว)

### 3.4 สร้างตารางและข้อมูลตัวอย่าง
```powershell
npm run db:migrate
npm run db:seed
npm run db:seed:demo
```

### 3.5 เปิดระบบ (ต้องเปิด 2 หน้าต่างค้างไว้)
```powershell
# หน้าต่างที่ 1 อยู่ในโฟลเดอร์ backend
npm run dev
```
```powershell
# หน้าต่างที่ 2 อยู่ในโฟลเดอร์ frontend
npm ci
npm run dev
```
เปิด **http://localhost:5173** บัญชีทดสอบทั้ง 5 บทบาทอยู่ใน `docs/user_manual.md` ข้อ 1

ครั้งต่อไปทำเฉพาะข้อ 3.5 (ไม่ต้อง `npm ci` ซ้ำ)

### 3.6 เช็กลิสต์ก่อนวันส่ง
- [ ] เปิด http://localhost:4000/api/health แล้วขึ้น `{"status":"ok"}`
- [ ] เข้าสู่ระบบได้ครบ 5 บทบาท
- [ ] ลองขอยืม > อนุมัติ > ส่งมอบ > รับคืน 1 รอบ
- [ ] ส่งออกรายงาน PDF และ Excel แล้วเปิดไฟล์ได้
- [ ] ปิดเครื่อง เปิดใหม่ แล้วรันได้ (โค้ดและแพ็กเกจติดตั้งไว้แล้ว จึงไม่ต้องใช้อินเทอร์เน็ต)

ข้อมูลใน MySQL **ไม่ได้** ไปกับ GitHub ถ้าต้องการย้ายข้อมูลจากคอมหลัก ให้ทำตาม `docs/installation_and_backup_manual.md` ข้อ 4

## ส่วนที่ 4: ทำงานร่วมกันในแต่ละวัน

แยก branch ต่อ 1 งาน ไม่แก้บน `main` โดยตรง

```powershell
# เริ่มงานใหม่
git switch main
git pull
git switch -c feature/ชื่องานภาษาอังกฤษ

# ทำเสร็จ
git add .
git commit -m "อธิบายสิ่งที่แก้"
git push -u origin HEAD
```
จากนั้นเข้า GitHub กด **Compare & pull request** ให้เพื่อนตรวจ แล้วกด **Merge**

หลัง `git pull` ทุกครั้ง
- ถ้า `package-lock.json` เปลี่ยน: รัน `npm ci` ในโฟลเดอร์นั้น
- ถ้ามีไฟล์ใหม่ใน `backend/src/db/migrations`: รัน `npm run db:migrate`

ข้อควรระวัง
- ห้ามแก้ไฟล์ migration เดิมที่เพื่อนรันไปแล้ว ให้สร้างไฟล์ใหม่
- ห้าม commit ไฟล์ `.env` ถ้าหลุดขึ้นไปแล้ว ให้เปลี่ยนรหัสผ่านและ `JWT_ACCESS_SECRET` ทันที

## ส่วนที่ 5: ปัญหาที่พบบ่อย

| อาการ | วิธีแก้ |
|---|---|
| `Access denied for user 'kinduem'` | `DB_PASSWORD` ใน `backend/.env` ไม่ตรงกับข้อ 3.2 |
| `ECONNREFUSED 127.0.0.1:3306` | MySQL ยังไม่เปิด กด Win+R พิมพ์ `services.msc` แล้ว Start บริการ `MySQL80` หรือ `MySQL84` |
| `EADDRINUSE :4000` | เปิด backend ค้างอยู่อีกหน้าต่าง ให้ปิดก่อน |
| หน้าเว็บขึ้น แต่เข้าสู่ระบบไม่ได้และแจ้งข้อผิดพลาด | backend ไม่ได้รัน ดูข้อความในหน้าต่างที่ 1 |
| ลืมรหัสผ่าน admin | ใน `backend` รัน `npm run admin:reset` จะกลับเป็นค่า `SEED_ADMIN_PASSWORD` |
