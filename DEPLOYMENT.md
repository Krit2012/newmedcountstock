# คู่มือการจัดการและอัปโหลดแอปพลิเคชันขึ้น Cloudflare Pages (Deployment Guide)

คู่มือนี้สำหรับแอดมินหรือนักพัฒนาในการตั้งค่าและอัปโหลดระบบ (Deploy) โปรเจกต์ต่าง ๆ ขึ้นระบบคลาวด์ของ Cloudflare Pages แบบแยกโปรเจกต์และลิงก์อิสระ (ตาม **วิธีที่ 2: Separate Pages Projects**)

---

## 🚀 1. การขึ้นระบบโปรเจกต์ใหม่ครั้งแรก (First-time Project Setup)

เมื่อคุณต้องการแยกแอปพลิเคชันย่อย (เช่น `trrpcarpark`) ออกมาเป็นลิงก์ของตัวเองแบบอิสระ (เช่น `https://trrpcarpark.pages.dev`) ให้ทำตามขั้นตอนดังนี้:

### ขั้นตอนที่ 1: สร้างพื้นที่โครงการบน Cloudflare
รันคำสั่งด้านล่างนี้ใน Terminal เพื่อลงทะเบียนสร้างชื่อโปรเจกต์ใหม่บนระบบ Cloudflare (แทนที่ `trrpcarpark` ด้วยชื่อโปรเจกต์ใหม่ที่คุณต้องการ):
```bash
npx wrangler pages project create trrpcarpark --production-branch main
```

### ขั้นตอนที่ 2: ทำการอัปโหลดไฟล์จริงขึ้นคลาวด์
อัปโหลดเฉพาะโฟลเดอร์ของแอปพลิเคชันนั้น ๆ (เช่น โฟลเดอร์ `public/trrpcarpark`) ไปยังชื่อโปรเจกต์ที่สร้างไว้ในขั้นตอนแรก:
```bash
npx wrangler pages deploy public/trrpcarpark --project-name=trrpcarpark
```
*ระบบจะเริ่มทำการอัปโหลดไฟล์ และแสดง URL สำหรับเปิดใช้งาน (เช่น `https://trrpcarpark.pages.dev`) เมื่อการทำงานเสร็จสิ้น*

---

## 🔄 2. การอัปเดตระบบในอนาคต (Updating Existing Projects)

เมื่อมีการแก้ไขโค้ด อัปเดต UI หรือฟังก์ชันใด ๆ ในโฟลเดอร์ของแอปพลิเคชันเรียบร้อยแล้ว และต้องการให้ระบบจริงอัปเดตตาม ให้รันคำสั่ง **Deploy** ซ้ำอีกครั้งได้ทันทีโดยไม่ต้องสร้างโครงการใหม่:

* **อัปเดตแอปจอดรถ (TRRP Car Park):**
  ```bash
  npx wrangler pages deploy public/trrpcarpark --project-name=trrpcarpark
  ```
* **อัปเดตแอปนับสต๊อกสินค้าหลัก (NewMed Stock Count):**
  ```bash
  npx wrangler pages deploy public --project-name=newmedcountstock
  ```

---

## 📋 3. รายการคำสั่งที่เป็นประโยชน์ (Useful Wrangler Commands)

| คำสั่ง | คำอธิบาย |
| :--- | :--- |
| `npx wrangler pages project list` | แสดงรายชื่อโครงการ Pages ทั้งหมดในบัญชี Cloudflare ของคุณ |
| `npx wrangler pages deployment list --project-name=<name>` | แสดงประวัติและลิงก์ของเวอร์ชันต่าง ๆ ที่เคยอัปโหลดในโครงการนั้น ๆ |
| `npx wrangler pages project delete <name>` | ลบโครงการ Pages นั้น ๆ ออกจากระบบ Cloudflare |

---

## 💡 ข้อแนะนำเพิ่มเติมสำหรับโปรเจกต์ใหม่ ๆ ในอนาคต
1. **แยกโฟลเดอร์อย่างเป็นสัดส่วน:** แนะนำให้สร้างโฟลเดอร์ของแอปพลิเคชันแยกจากกันภายใต้ `public/` เช่น `public/app-a`, `public/app-b`
2. **การทำงานแบบ Offline/จำลองในเครื่อง:** สามารถเปิดใช้งาน Express Server ที่รันด้วยคำสั่ง `npm run dev` (หรือ `node server.js`) เพื่อทดลองเปิดผ่าน `localhost:3000/ชื่อแอปย่อย/` ได้ก่อนจัดส่งขึ้นเซิร์ฟเวอร์จริง
3. **การเข้าใช้งานหลังบ้านของ Cloudflare:** สามารถล็อกอินผ่านเบราว์เซอร์ปกติที่เว็บ **[dash.cloudflare.com](https://dash.cloudflare.com)** เข้าไปที่หัวข้อ **Workers & Pages** เพื่อคลิกดูสถิติ, จัดการประวัติการอัปโหลด หรือผูกโดเมนส่วนตัว (Custom Domain) ของคุณผ่านหน้าเว็บได้ตลอดเวลา
