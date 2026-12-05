THAIDUB AI v2 — REAL DUBBING API INTEGRATION

มีอะไรทำงานได้ในเวอร์ชันนี้
- เว็บ responsive สำหรับมือถือ/iPad
- อัปโหลดวิดีโอไปยังเซิร์ฟเวอร์
- เชื่อมต่อ ElevenLabs Dubbing v2 API ผ่าน server-side API key
- สร้างโปรเจกต์พากย์ภาษาอังกฤษ -> ไทย
- ตรวจสอบสถานะงานจาก API
- ดึง transcript ภาษาไทยเมื่อพากย์เสร็จ
- ส่งออก MP4 โดยใช้ FFmpeg นำเสียงพากย์ไปแทน audio track เดิม และฝังซับไทยเป็น soft subtitle track
- API key ไม่ถูกส่งไปฝั่ง browser

การตั้งค่า (จำเป็น)
1) สร้าง API Key ที่ ElevenLabs: https://elevenlabs.io/app/settings/api-keys
2) ตั้ง Environment Variable บน Render/โฮสต์:
   ELEVENLABS_API_KEY = API key ของคุณ
   PORT = 3000 (โดยทั่วไป Render กำหนดให้เอง)
3) Build command: npm install
4) Start command: npm start
5) ใช้ Node.js 20+
6) ต้องมี persistent disk/พื้นที่เก็บไฟล์เพียงพอ เพราะไฟล์ต้นฉบับและผลลัพธ์ถูกเก็บชั่วคราวบนเซิร์ฟเวอร์

ข้อจำกัดสำคัญของผู้ให้บริการ/เวอร์ชัน
- Dubbing v2 API ทำ automatic dubbing โดยพยายามรักษาโทน/เสียงต้นฉบับ ไม่ใช่การเลือกเสียงเด็ก/ชาย/หญิงแยกตัวละครแบบ manual
- การแก้ไข transcript/translation ราย segment และสั่ง regenerate ผ่าน API จำกัดเฉพาะ Enterprise ตามเอกสารผู้ให้บริการ
- ตัวเลือกเสียง 10 แบบในหน้าเว็บยังเป็น UI ตัวอย่าง ไม่ได้ส่งผลต่อเสียงที่ API สร้าง
- API รับไฟล์ได้สูงสุด 3 GiB ต่อไฟล์ตามเอกสาร Dubbing project; เซิร์ฟเวอร์/โฮสต์อาจจำกัดน้อยกว่านั้น
- ไม่มีระบบใดรับประกันความยาวหรือขนาดไฟล์ไม่จำกัด
- การส่งออก MP4 นี้แทนที่ audio track ทั้งแทร็กด้วยเสียงจาก Dubbing API แล้วใส่ซับไทยเป็น soft subtitle track. ถ้าเสียงผลลัพธ์จากผู้ให้บริการไม่มี ambience/background track แยกไว้ จะไม่สามารถคงเสียงพื้นหลังเดิมด้วยวิธี mux ธรรมดาได้; ต้องใช้ source separation แยกเสียงพูด/พื้นหลังเพิ่มเติม
- ซับแบบฝังติดภาพ (hardcoded/burned-in) ที่อยู่ในภาพวิดีโอต้นฉบับไม่สามารถลบออกด้วยการเปลี่ยน subtitle track ได้
- โปรเจกต์นี้ยังเป็น single-instance starter: ข้อมูลงานอยู่ใน memory; ถ้าเซิร์ฟเวอร์ restart งานที่เคยทำจะไม่ปรากฏในหน้าเว็บ แม้โปรเจกต์ฝั่ง ElevenLabs ยังอยู่

เริ่มในเครื่อง
npm install
ตั้ง ELEVENLABS_API_KEY ใน environment
npm start
เปิด http://localhost:3000

เอกสาร API ที่ใช้:
https://elevenlabs.io/docs/api-reference/dubbing/create-project
https://elevenlabs.io/docs/api-reference/dubbing/get-project
https://elevenlabs.io/docs/api-reference/dubbing/language-targets/create-language-target
https://elevenlabs.io/docs/api-reference/dubbing/target-transcript/get-target-transcript
