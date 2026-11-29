# Kore OCR

OCR לעברית ולכתב רש״י. חלון אחד, קובץ exe אחד, ללא התקנה.

- **גרור / הדבק / הוסף** תמונות או PDF ← **זהה טקסט** (Ctrl+Enter) ← **העתק** או **שמור**.
- שלושה מנועים, נבחרים מרשימה (הזמינים בלבד מוצגים):
  - **מובנה** – Tesseract ב-WASM, מודלים של מרובע ורש״י כלולים. עובד בכל מחשב.
  - **Tesseract מהיר** – אם `tesseract.exe` נמצא ליד האפליקציה (`engines/tesseract/`), ב-PATH או בהתקנה רגילה.
  - **Windows OCR** – אם נמצא `ocr_backend.exe` ב-`engines/winocr/backend/` או במשתנה `KORE_WINOCR`.
- נייד: אפשר להעתיק את `kore-ocr.exe` לכל מקום. דורש WebView2 (קיים כברירת מחדל ב-Windows 10/11).

## בנייה
דחיפה ל-`main` מריצה את `.github/workflows/build.yml` ומפיקה `kore-ocr.exe` תחת Actions ← Artifacts.
מקומית: `cd src-tauri && cargo build --release --features custom-protocol`.
