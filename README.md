# Kore OCR

OCR לעברית ולכתב רש״י. חלון אחד, קובץ exe אחד, ללא התקנה. (לשימוש אישי)

**שימוש:** גרור / הדבק (Ctrl+V) / הוסף תמונות או PDF ← **זהה טקסט** (Ctrl+Enter) ← **העתק** או **שמור**.

## הורדה
Actions ← הריצה האחרונה ← Artifacts:
- `KoreOCR-portable` – תיקייה ניידת מלאה (exe + models + engines).
- `kore-ocr-exe-only` – ה-exe הקטן בלבד (מנוע מובנה, בלי המנועים החיצוניים).

## מנועים (נבחרים מהרשימה, מוצגים רק הזמינים)
| מנוע | מיקום | הערות |
|---|---|---|
| מובנה | בתוך ה-exe | Tesseract/WASM, עובד בכל מחשב |
| Tesseract מהיר | `engines/tesseract/tesseract.exe` | מהיר פי כמה מהמובנה |
| Windows OCR | `engines/winocr/backend/ocr_backend.exe` | המהיר והמדויק; או משתנה סביבה `KORE_WINOCR` |

`engines/` נמצא ב-Release בשם `engines-v1` (קובץ `engines.zip`), וה-CI מצרף אותו אוטומטית לחבילה.

## מודלים
מובנים: `heb4` (מרובע), `DictaRashi`, `heb_rashi7` (רש״י).
**להוספת מודל משלך:** שים קובץ `שם.traineddata` בתיקיית `models/` ליד ה-exe — הוא יופיע ברשימה בהפעלה הבאה (עובד גם במנוע המובנה וגם ב-Tesseract המהיר).

## בנייה מקומית
`cd src-tauri && cargo build --release --features custom-protocol`
