/**
 * The terms a borrower accepts before using the system (DES-002). This is a plain-language summary of
 * what the system actually does with their data: what is collected (requirement.md), where the Vercel
 * deployment keeps it (DEPLOY-VERCEL.md: Singapore), and which outside services receive parts of it
 * (LINE and calendar subscriptions). It is kept permanently, with no way to edit or delete it in the system.
 *
 * IF THE HOSTING MOVES (for example to the server in Thailand described in deploy/RUNBOOK.md), change the
 * "where it is kept" section too.
 *
 * IT IS A DRAFT: the lender must approve the wording (ideally after legal review) before real
 * borrowers see it. Change the text here; if the wording changes materially, raise PDPA_VERSION in
 * api/src/auth/pdpa.ts as well: every borrower then has to accept again before using the system.
 */
export const PDPA_TITLE = "เงื่อนไขการเก็บและใช้ข้อมูลส่วนบุคคล";

export const PDPA_SECTIONS: ReadonlyArray<{ heading: string; body: string }> = [
  {
    heading: "ข้อมูลที่เก็บ",
    body: "ชื่อ-นามสกุลจริง เลขบัตรประชาชนและรูปถ่ายบัตรประชาชน เบอร์โทรศัพท์ ชื่อธนาคารและเลขบัญชีที่ใช้รับเงิน ข้อมูลคำขอยืม สัญญา การรับเงิน และการชำระคืน รูปสลิปการโอนเงิน รวมถึงประวัติการยืมเดิมของท่านที่ผู้ให้กู้นำเข้าระบบ",
  },
  {
    heading: "วัตถุประสงค์",
    body: "เพื่อยืนยันตัวตนของท่าน พิจารณาและจัดการสัญญาเงินยืม โอนเงินให้ท่าน ติดตามการชำระคืน คิดดอกเบี้ยและค่าปรับตามที่ตกลง และทำรายงานภายในของผู้ให้กู้",
  },
  {
    heading: "สถานที่เก็บข้อมูล (อยู่นอกประเทศไทย)",
    body: "ฐานข้อมูลและไฟล์ รวมถึงรูปบัตรประชาชนและสลิป เก็บบนบริการคลาวด์ของผู้ให้บริการภายนอก (Vercel และ Neon) ซึ่งเครื่องเซิร์ฟเวอร์ตั้งอยู่ที่ประเทศสิงคโปร์ มาตรฐานการคุ้มครองข้อมูลส่วนบุคคลของต่างประเทศอาจแตกต่างจากประเทศไทย",
  },
  {
    heading: "ระยะเวลาเก็บรักษา",
    body: "ข้อมูลเก็บไว้ถาวร ระบบไม่ลบข้อมูลโดยอัตโนมัติ",
  },
  {
    heading: "ผู้ที่เข้าถึงข้อมูลได้",
    body: "ภายในระบบ ผู้ดูแลระบบของผู้ให้กู้เป็นผู้เห็นข้อมูลของผู้ยืม ส่วนท่านเห็นได้เฉพาะข้อมูลของท่านเอง รูปบัตรประชาชนและสลิปเปิดดูได้เฉพาะผู้ดูแลระบบ เลขบัตรประชาชนและเลขบัญชีเก็บแบบเข้ารหัส ผู้ให้บริการคลาวด์ข้างต้นเป็นผู้ประมวลผลข้อมูลให้ผู้ให้กู้",
  },
  {
    heading: "การส่งข้อมูลให้บริการภายนอก",
    body: "เพื่อแจ้งเตือนผู้ให้กู้ ระบบอาจส่งชื่อของท่าน เลขที่สัญญา จำนวนเงิน และวันที่ ไปยัง LINE และปฏิทินออนไลน์ของผู้ให้กู้ (เช่น Google Calendar หรือ iCloud) ซึ่งอาจเก็บข้อมูลไว้นอกประเทศไทย โดยไม่ส่งเลขบัตรประชาชน รูปบัตร เลขบัญชีของท่าน หรือรูปสลิปไปในช่องทางเหล่านี้",
  },
  {
    heading: "สิทธิของท่าน",
    body: "ท่านมีสิทธิตามกฎหมายคุ้มครองข้อมูลส่วนบุคคล เช่น ขอเข้าถึง ขอสำเนา ขอแก้ไข ขอลบ คัดค้านการใช้ข้อมูล และร้องเรียนต่อสำนักงานคณะกรรมการคุ้มครองข้อมูลส่วนบุคคล ระบบนี้ไม่มีช่องทางยื่นคำขอในตัว กรุณาติดต่อผู้ให้กู้โดยตรง",
  },
  {
    heading: "การยอมรับ",
    body: "ท่านต้องยอมรับเงื่อนไขนี้จึงจะใช้งานระบบได้ การกดยอมรับถือว่าท่านรับทราบและยินยอมให้เก็บและส่งข้อมูลไปต่างประเทศตามที่ระบุข้างต้น ระบบจะบันทึกวันและเวลาที่ท่านยอมรับ",
  },
];
