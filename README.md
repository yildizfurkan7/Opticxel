<div align="center">

# Opticxel

**Basılı anketleri telefon kamerasıyla okuyan, işaretleri OMR ile çözen ve sonuçları Excel'e aktaran mobil + backend sistemi.**
**A mobile + backend system that reads paper surveys with a phone camera, decodes the marks with OMR and exports the answers to Excel.**

[🇹🇷 Türkçe](#türkçe) | [🇬🇧 English](#english)

![Python](https://img.shields.io/badge/Python-3.11+-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![OpenCV](https://img.shields.io/badge/OpenCV-5C3EE8?logo=opencv&logoColor=white)
![Expo](https://img.shields.io/badge/Expo-React%20Native-000020?logo=expo&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![License](https://img.shields.io/badge/license-MIT-green)

<img src="docs/media/demo.gif" alt="Opticxel demo" width="300">

</div>

---

## Türkçe

### Projenin Amacı

Kâğıt anketleri elle Excel'e girmek yavaş ve hataya açıktır. **Opticxel** bu işi şöyle otomatikleştirir:

1. Anket sayfasının telefonla fotoğrafı çekilir.
2. Sunucu, fotoğrafı boş anket şablonuyla hizalar ve her baloncuğun dolu olup olmadığını ölçer (OMR, *Optical Mark Recognition*).
3. Emin olunamayan sorular (çift işaret, silik işaret, boş bırakma) kullanıcıya gösterilir ve tek dokunuşla düzeltilir (*human-in-the-loop*).
4. Onaylanan yanıtlar, şablonun biçimi ve veri doğrulama kuralları bozulmadan Excel dosyasına yazılır.

Proje bir ders projesi olarak geliştirildi. Depoda örnek olarak 2 sayfalık, 85 soruluk **"Kampüs Yaşamı ve Öğrenci Deneyimi Anketi"** formu yer alıyor. Uygulama 18 anket grubu (Grup A–R) ve toplam 570 anket için yapılandırılmış durumda. Form tek bir JSON dosyasından üretildiği için başka bir anketle kolayca değiştirilebilir.

### Temel Özellikler

- 📷 **Kamera ile tarama:** Kılavuz çerçeveli kamera ekranı. Fotoğraf yerine galeriden seçim de mümkün.
- 🎯 **Sağlam hizalama:** SIFT/ORB öznitelik eşleştirme, homografi ve yerel ızgara düzeltmesi. Eğik ya da perspektifli fotoğraflar da okunur.
- 💡 **Işık normalizasyonu:** Gölge ve parlama farkları CLAHE ile dengelenir.
- ✅ **Güven skoru:** Her soru için en olası şık seçilir. Belirsiz sorular `needs_review` olarak işaretlenir.
- 🖼️ **Görsel önizleme:** Yeşil = emin, sarı = aday, kırmızı = çift/boş.
- 📊 **Excel entegrasyonu:** Her grup için ayrı dosya ve tüm anketleri içeren bir ana dosya oluşur. Stiller ve *Data Validation* kuralları korunur.
- 👥 **Çoklu kullanıcı:** Aynı anda tarayan cihazlar için anket numarası rezervasyonu yapılır, çakışan kayıt otomatik olarak boş satıra taşınır.
- 🗂️ **Kayıt yönetimi:** Kaydedilen anketler görüntülenebilir, düzenlenebilir ve silinebilir. Excel ya da ZIP olarak dışa aktarılabilir.
- 🌙 Açık/koyu tema, Android, iOS (Expo Go) ve web desteği.

### Arayüz

<p align="center">
  <img src="docs/media/screenshot-home.png" width="200" alt="Ana ekran">
  <img src="docs/media/screenshot-review.png" width="200" alt="Onay ekranı">
  <img src="docs/media/screenshot-saved.png" width="200" alt="Kayıt sonrası">
  <img src="docs/media/screenshot-detail.png" width="200" alt="Anket detayı">
</p>

| Ana ekran | OMR onay ekranı | Kayıt sonrası | Anket detayı |
|:-:|:-:|:-:|:-:|
| Grup seçimi, sıradaki anket no, doluluk | İşaretli önizleme + kontrol gerektiren sorular | Kayıt listesi güncellenir | 85 yanıtı görüntüleme / düzenleme |

**Excel çıktısı:** Her satır bir anket, her sütun bir soru.

<img src="docs/media/excel-output.png" width="560" alt="Excel çıktısı">

**Anket formu:** Köşe hizalama işaretleri, 5'li Likert tabloları ve çoktan seçmeli profil soruları. Yazdırılabilir A4 hali: [`docs/survey_form.pdf`](docs/survey_form.pdf).

<img src="docs/media/survey-form.png" width="620" alt="Anket formu">

### Programın Çalışma Mantığı

```mermaid
flowchart LR
    A[📱 Expo uygulaması<br/>fotoğraf çekimi] -->|POST /api/scan/1-2| B[FastAPI]
    B --> C[OMR motoru<br/>OpenCV]
    C --> C1[1. Hizalama<br/>SIFT/ORB + homografi]
    C1 --> C2[2. Işık normalizasyonu<br/>CLAHE]
    C2 --> C3[3. Baloncuk skorlama<br/>şablonla fark]
    C3 --> C4[4. Karar + güven<br/>needs_review]
    C4 -->|sonuçlar + önizleme| A
    A -->|kullanıcı onayı<br/>POST /api/save| D[Excel servisi<br/>openpyxl]
    D --> E[(data/groups/*.xlsx)]
    D --> F[(data/survey_master.xlsx)]
    D --> G[(SQLite geçmiş<br/>+ rezervasyonlar)]
```

**1. Girdi.** Mobil uygulama önce 1. sayfanın, sonra 2. sayfanın fotoğrafını backend'e gönderir. Fotoğraf multipart ya da base64 olarak gidebilir. Tünel ve web modunda istekler Metro sunucusu üzerinden backend'e aktarılır.

**2. Hizalama.** `omr_engine.py`, gelen fotoğrafla `backend/templates/blank_page*.jpg` şablonu arasında SIFT (yedek olarak ORB) eşleştirmesi yapar. Ardından `findHomography` ve `warpPerspective` ile fotoğrafı şablonla aynı piksel düzlemine oturtur. Kâğıdın kıvrılmasından kaynaklanan küçük kaymalar yerel ofsetlerle düzeltilir.

**3. Skorlama.** `coords_page*.json` her baloncuğun merkezini, yarıçapını ve hangi Excel sütununa karşılık geldiğini tutar (bu dosyalar formu çizen `scripts/build_survey_form.py` tarafından üretilir, bu yüzden her baloncuğun yeri birebir bilinir). Her baloncuğun koyuluğu boş şablondaki değeriyle karşılaştırılarak bir doluluk skoru hesaplanır.

**4. Karar.** Her soruda en yüksek skorlu şık seçilir. Skor eşiğin altındaysa (boş) ya da en yüksek iki skor birbirine çok yakınsa (çift işaret) soru `needs_review` olur. Sonuçlar renkli bir önizleme görseliyle birlikte uygulamaya döner.

**5. Onay ve Excel.** Kullanıcı yalnızca işaretli soruları kontrol eder ve kaydeder. `excel_service.py`, şablondan türetilmiş grup dosyasında `anket_no + 2` numaralı satıra değerleri yazar (1. ve 2. satırlar başlıktır), ardından aynı satırı ana dosyaya da yansıtır. Yazma işlemi geçici dosya üzerinden atomik olarak yapılır. İşlem geçmişi ve anket numarası rezervasyonları SQLite'ta tutulur.

### API Uç Noktaları

| Metot | Yol | Açıklama |
|---|---|---|
| `GET` | `/health` | Servis durumu |
| `GET` | `/api/groups` | Gruplar, kapasite ve doluluk |
| `GET` | `/api/questions` | 85 sorunun sütun/şık haritası |
| `GET` | `/api/next-id` | Grubun sıradaki boş anket numarası (rezervasyonlu) |
| `POST` | `/api/scan/{page}` | Fotoğraf yükleyip OMR sonucu alma |
| `POST` | `/api/scan-base64/{page}` | Base64 görüntü ile tarama |
| `POST` | `/api/scan-sample/{page}` | Örnek görselle demo tarama |
| `POST` | `/api/save` | Onaylanan yanıtları Excel'e yazma |
| `GET` / `DELETE` | `/api/surveys/{no}` | Tek anketi görüntüleme / temizleme |
| `GET` | `/api/surveys` | Grubun kayıt listesi |
| `GET` | `/api/export?group_id=…` | Grup Excel'i, `master` ya da `zip` |

Etkileşimli dokümantasyon: `http://localhost:8000/docs`

### Teknolojiler

| Katman | Teknoloji |
|---|---|
| Mobil | Expo, React Native, TypeScript, expo-camera, expo-file-system, expo-sharing |
| Backend | Python 3.11+, FastAPI, Uvicorn, Pydantic |
| Görüntü işleme | OpenCV (SIFT/ORB, homografi, CLAHE), NumPy |
| Veri | openpyxl (Excel), SQLite |
| Form üretimi | cairo (cairocffi): PNG/JPEG şablon + vektör PDF |
| Dağıtım | Docker, docker-compose |
| Test | pytest, FastAPI TestClient |

### Klasör Yapısı

```text
Opticxel/
├── backend/
│   ├── app/
│   │   ├── main.py            # FastAPI uç noktaları
│   │   ├── omr_engine.py      # OpenCV OMR motoru
│   │   ├── excel_service.py   # Excel okuma/yazma (stil ve doğrulama korumalı)
│   │   ├── groups.py          # Anket grupları (Grup A–R) ve kapasiteleri
│   │   ├── question_meta.py   # Soru/şık haritası (koordinat dosyalarından okunur)
│   │   ├── state_store.py     # SQLite geçmiş ve rezervasyon katmanı
│   │   ├── schemas.py         # Pydantic modelleri
│   │   └── config.py          # Ortam değişkenleri ve yollar
│   ├── templates/             # survey_definition.json + ondan üretilen form görselleri, koordinatlar, Excel şablonu
│   ├── samples/               # Sentetik (yapay) dolu anket fotoğrafları + cevap anahtarı
│   ├── tests/                 # Uçtan uca API ve OMR testleri
│   ├── requirements.txt
│   ├── requirements-dev.txt
│   └── Dockerfile
├── mobile/
│   ├── App.tsx                # Ekran akışı (Ana → Kamera → Onay → Kayıt)
│   └── src/
│       ├── components/        # HomeScreen, CameraScreen, ReviewScreen, SurveyDetailScreen
│       ├── services/api.ts    # Backend istemcisi
│       ├── types/             # API tipleri
│       └── theme/             # Açık/koyu tema
├── examples/
│   └── sample_survey_output.xlsx   # Örnek anketin taranmış Excel çıktısı
├── docs/
│   ├── survey_form.pdf        # Yazdırılabilir A4 anket formu
│   └── media/                 # Ekran görüntüleri ve GIF
├── scripts/                   # Başlatma betikleri, form üretici, sentetik örnek üretici
├── data/                      # Çalışma zamanında oluşur (git'e girmez)
├── .env.example
└── docker-compose.yml
```

### Kurulum ve Çalıştırma

#### Ön Koşullar
- Python **3.11+**
- Node.js **20+** ve npm
- Telefonda **Expo Go** uygulaması (ya da tarayıcı)
- *(İsteğe bağlı)* Docker

#### 1. Depoyu klonlayın
```bash
git clone https://github.com/yildizfurkan7/Opticxel.git
cd Opticxel
cp .env.example .env          # Windows: copy .env.example .env
```
`.env` dosyası isteğe bağlıdır, varsayılan değerlerle de çalışır.

| Değişken | Varsayılan | Açıklama |
|---|---|---|
| `OPTICXEL_DATA_DIR` | `data` | Üretilen Excel dosyaları ve SQLite veritabanı |
| `OPTICXEL_TEMPLATE_EXCEL` | `backend/templates/survey_template.xlsx` | Boş Excel şablonu |
| `OPTICXEL_CORS_ORIGINS` | `*` | İzin verilen kaynaklar (virgülle ayrılır) |
| `OPTICXEL_MAX_UPLOAD_MB` | `15` | En büyük fotoğraf boyutu |

#### 2. Backend
```bash
python -m venv .venv
# Windows: .venv\Scripts\activate   |   macOS/Linux: source .venv/bin/activate
pip install -r backend/requirements.txt
python -m uvicorn backend.app.main:app --host 0.0.0.0 --port 8000 --reload
```
Windows'ta bu adımların hepsini `scripts\start_backend.bat` yapar (macOS/Linux için `scripts/start_backend.sh`). Swagger arayüzü: <http://localhost:8000/docs>

Docker ile çalıştırmak için:
```bash
docker compose up --build -d
```

#### 3. Mobil uygulama
```bash
cd mobile
npm install
npx expo start          # telefonda Expo Go ile QR kodu okutun
npx expo start --web    # ya da tarayıcıda açın
```
Windows'ta `scripts\start_mobile.bat` LAN, tünel ve web modlarından birini seçtirir.

> Telefon ile bilgisayar **aynı Wi-Fi ağında** olmalıdır. Uygulama backend adresini kendisi bulur. Bulamazsa sağ üstteki **"Bağlı/Bağlantı"** rozetine dokunup `http://<bilgisayar-ip>:8000` adresini girin ya da `mobile/.env` dosyasında `EXPO_PUBLIC_API_URL` değerini ayarlayın.

#### 4. Testler
```bash
pip install -r backend/requirements-dev.txt
python -m pytest backend/tests -q
```

> **Not:** `backend/samples/` içindeki dolu anket fotoğrafları gerçek bir katılımcıya ait değildir. Boş şablon üzerine rastgele işaretlenerek `python scripts/generate_sample_survey.py` ile üretilmiştir. Testler, OMR sonucunu `answer_key.json` ile birebir karşılaştırır.

#### Kendi anketinize uyarlama
Bütün anket tek bir dosyada tanımlı: `backend/templates/survey_definition.json`. Başlık, bölümler, sorular, şıklar ve Likert ölçekleri bu dosyada durur.
1. JSON dosyasındaki soruları ve bölümleri düzenleyin.
2. Formu ve ondan türeyen bütün dosyaları yeniden üretin:
   ```bash
   pip install cairocffi
   python scripts/build_survey_form.py      # form görselleri, koordinatlar, Excel şablonu, PDF
   python scripts/generate_sample_survey.py # sentetik dolu örnekler + cevap anahtarı
   ```
3. `docs/survey_form.pdf` dosyasını yazdırın, doldurun ve uygulamayla tarayın.
4. Gerekirse `groups.py` içindeki grupları ve kapasiteleri güncelleyin.

> Mobil arayüzdeki sayfa başına soru sayıları (41 + 44 = 85) sabittir. Toplam soru sayısını değiştirirseniz `config.py` içindeki `TOTAL_QUESTIONS` değerini ve `SurveyDetailScreen.tsx` dosyasındaki etiketleri de güncelleyin.

### Ekip

| | Ad | GitHub |
|---|---|---|
| 👤 | Furkan Yıldız | [@yildizfurkan7](https://github.com/yildizfurkan7) |
| 👤 | Fatih Bülbül | [@FFFatih](https://github.com/FFFatih) |
| 👤 | İlker Adanur | [@ilkerAdanur](https://github.com/ilkerAdanur) |

---

## English

### Purpose

Typing paper surveys into Excel by hand is slow and error-prone. **Opticxel** automates the process:

1. You take a photo of a survey page with your phone.
2. The server aligns the photo to the blank survey template and measures how filled each bubble is (OMR, *Optical Mark Recognition*).
3. Uncertain questions (double marks, faint marks, blanks) are shown to the user, who fixes them with one tap (*human-in-the-loop*).
4. The confirmed answers are written to an Excel file without breaking the template's formatting or data-validation rules.

The project was developed as a course project. The repository ships a sample 2-page, 85-question **"Campus Life & Student Experience Survey"** (in Turkish). The app is configured for 18 survey groups (Group A–R) and 570 surveys in total. The form is generated from a single JSON file, so it can easily be swapped for another survey.

### Key Features

- 📷 **Camera scanning:** a camera screen with an alignment guide, or pick a photo from the gallery.
- 🎯 **Robust alignment:** SIFT/ORB feature matching, homography and a local grid correction, so tilted or perspective photos still work.
- 💡 **Lighting normalisation:** shadows and glare are evened out with CLAHE.
- ✅ **Confidence scoring:** the most likely option is picked for each question, and ambiguous ones are flagged as `needs_review`.
- 🖼️ **Visual preview:** green = confident, yellow = candidate, red = double/blank.
- 📊 **Excel integration:** one file per group plus a master file with every survey. Styles and *Data Validation* rules are preserved.
- 👥 **Multi-user:** survey numbers are reserved for devices scanning at the same time, and a colliding save is moved to the next free row automatically.
- 🗂️ **Record management:** view, edit and clear saved surveys, and export them as Excel or ZIP.
- 🌙 Light/dark theme, with Android, iOS (Expo Go) and web support.

### Screenshots

<p align="center">
  <img src="docs/media/screenshot-home.png" width="200" alt="Home">
  <img src="docs/media/screenshot-review.png" width="200" alt="Review">
  <img src="docs/media/screenshot-saved.png" width="200" alt="After save">
  <img src="docs/media/screenshot-detail.png" width="200" alt="Survey detail">
</p>

| Home | OMR review | After saving | Survey detail |
|:-:|:-:|:-:|:-:|
| Group picker, next survey no., progress | Annotated preview + questions to check | Record list updates | View / edit all 85 answers |

**Excel output:** one row per survey, one column per question.

<img src="docs/media/excel-output.png" width="560" alt="Excel output">

**Survey form:** corner alignment markers, 5-point Likert tables and multiple-choice profile questions. Printable A4 version: [`docs/survey_form.pdf`](docs/survey_form.pdf).

<img src="docs/media/survey-form.png" width="620" alt="Survey form">

**Usage GIF:** demo scan → review → save → detail (see the top of this page, `docs/media/demo.gif`).

### How It Works

```mermaid
flowchart LR
    A[📱 Expo app<br/>takes photo] -->|POST /api/scan/1-2| B[FastAPI]
    B --> C[OMR engine<br/>OpenCV]
    C --> C1[1. Alignment<br/>SIFT/ORB + homography]
    C1 --> C2[2. Lighting normalisation<br/>CLAHE]
    C2 --> C3[3. Bubble scoring<br/>difference to template]
    C3 --> C4[4. Decision + confidence<br/>needs_review]
    C4 -->|results + preview| A
    A -->|user confirms<br/>POST /api/save| D[Excel service<br/>openpyxl]
    D --> E[(data/groups/*.xlsx)]
    D --> F[(data/survey_master.xlsx)]
    D --> G[(SQLite history<br/>+ reservations)]
```

**1. Input.** The mobile app sends the photo of page 1, then page 2, to the backend as multipart or base64. In tunnel and web mode, Metro proxies the requests to the backend.

**2. Alignment.** `omr_engine.py` matches the photo against `backend/templates/blank_page*.jpg` using SIFT (with ORB as a fallback). `findHomography` and `warpPerspective` then map the photo onto the template's pixel grid. Small shifts from paper curl are fixed with local offsets.

**3. Scoring.** `coords_page*.json` stores each bubble's centre, radius and target Excel column. These files are produced by `scripts/build_survey_form.py`, the same script that draws the form, so every bubble position is known exactly. Each bubble's darkness is compared with its value on the blank template to get a fill score.

**4. Decision.** The option with the highest score wins. A question becomes `needs_review` when every score is below the threshold (blank) or the top two scores are too close (double mark). The results go back to the app together with a colour-coded preview image.

**5. Review and Excel.** The user checks only the flagged questions and saves. `excel_service.py` writes the values to row `survey_no + 2` of the group workbook derived from the template (rows 1–2 are headers), then mirrors the same row into the master workbook. Writes are atomic via a temporary file. Scan history and survey-number reservations are kept in SQLite.

### API Endpoints

| Method | Path | Description |
|---|---|---|
| `GET` | `/health` | Service status |
| `GET` | `/api/groups` | Groups with capacity and progress |
| `GET` | `/api/questions` | Column/option map of the 85 questions |
| `GET` | `/api/next-id` | Next free survey number of a group (reserved) |
| `POST` | `/api/scan/{page}` | Upload a photo and get OMR results |
| `POST` | `/api/scan-base64/{page}` | Scan a base64 image |
| `POST` | `/api/scan-sample/{page}` | Demo scan with the bundled sample |
| `POST` | `/api/save` | Write confirmed answers to Excel |
| `GET` / `DELETE` | `/api/surveys/{no}` | Read / clear a single survey |
| `GET` | `/api/surveys` | List a group's records |
| `GET` | `/api/export?group_id=…` | A group's workbook, `master` or `zip` |

Interactive docs: `http://localhost:8000/docs`

### Tech Stack

| Layer | Technology |
|---|---|
| Mobile | Expo, React Native, TypeScript, expo-camera, expo-file-system, expo-sharing |
| Backend | Python 3.11+, FastAPI, Uvicorn, Pydantic |
| Computer vision | OpenCV (SIFT/ORB, homography, CLAHE), NumPy |
| Data | openpyxl (Excel), SQLite |
| Form generation | cairo (cairocffi): template images + vector PDF |
| Deployment | Docker, docker-compose |
| Testing | pytest, FastAPI TestClient |

### Project Structure

```text
Opticxel/
├── backend/app/        # FastAPI app: API, OMR engine, Excel & SQLite layers
├── backend/templates/  # survey_definition.json + generated form images, coordinates, Excel template
├── backend/samples/    # synthetic filled survey photos + answer key (demo/tests)
├── backend/tests/      # end-to-end API + OMR tests
├── mobile/             # Expo app (App.tsx + src/components, services, types, theme)
├── examples/           # sample_survey_output.xlsx produced from the sample survey
├── docs/               # survey_form.pdf (printable form) + media/ (screenshots, GIF)
├── scripts/            # start scripts, form builder, synthetic sample generator
├── data/               # created at runtime, git-ignored
├── .env.example
└── docker-compose.yml
```

### Setup and Running

#### Prerequisites
- Python **3.11+**
- Node.js **20+** and npm
- The **Expo Go** app on your phone (or a web browser)
- *(Optional)* Docker

#### 1. Clone the repository
```bash
git clone https://github.com/yildizfurkan7/Opticxel.git
cd Opticxel
cp .env.example .env          # Windows: copy .env.example .env
```
The `.env` file is optional, and the defaults work as they are.

| Variable | Default | Description |
|---|---|---|
| `OPTICXEL_DATA_DIR` | `data` | Generated Excel files and the SQLite database |
| `OPTICXEL_TEMPLATE_EXCEL` | `backend/templates/survey_template.xlsx` | Blank Excel template |
| `OPTICXEL_CORS_ORIGINS` | `*` | Allowed origins (comma-separated) |
| `OPTICXEL_MAX_UPLOAD_MB` | `15` | Maximum photo size |

#### 2. Backend
```bash
python -m venv .venv
# Windows: .venv\Scripts\activate   |   macOS/Linux: source .venv/bin/activate
pip install -r backend/requirements.txt
python -m uvicorn backend.app.main:app --host 0.0.0.0 --port 8000 --reload
```
On Windows, `scripts\start_backend.bat` does all of this (`scripts/start_backend.sh` on macOS/Linux). Swagger UI: <http://localhost:8000/docs>

To run it with Docker:
```bash
docker compose up --build -d
```

#### 3. Mobile app
```bash
cd mobile
npm install
npx expo start          # scan the QR code with Expo Go
npx expo start --web    # or open it in a browser
```
On Windows, `scripts\start_mobile.bat` lets you choose LAN, tunnel or web mode.

> Your phone and computer must be on the **same Wi-Fi network**. The app detects the backend address automatically. If it can't, tap the **"Bağlı/Bağlantı"** (connection) badge in the top right and enter `http://<computer-ip>:8000`, or set `EXPO_PUBLIC_API_URL` in `mobile/.env`.

#### 4. Tests
```bash
pip install -r backend/requirements-dev.txt
python -m pytest backend/tests -q
```

> **Note:** the filled survey photos in `backend/samples/` do not belong to any real respondent. They are generated by `python scripts/generate_sample_survey.py`, which marks the blank template at random. The tests compare the OMR output with `answer_key.json` answer by answer.

#### Adapting it to your own survey
The whole survey is defined in one file: `backend/templates/survey_definition.json`. The title, sections, questions, options and Likert scales all live there.
1. Edit the questions and sections in the JSON file.
2. Regenerate the form and everything derived from it:
   ```bash
   pip install cairocffi
   python scripts/build_survey_form.py      # form images, coordinates, Excel template, PDF
   python scripts/generate_sample_survey.py # synthetic filled samples + answer key
   ```
3. Print `docs/survey_form.pdf`, fill it in and scan it with the app.
4. If needed, update the groups and capacities in `groups.py`.

> The per-page question counts in the mobile UI (41 + 44 = 85) are fixed. If you change the total number of questions, also update `TOTAL_QUESTIONS` in `config.py` and the labels in `SurveyDetailScreen.tsx`.

### Team

| | Name | GitHub |
|---|---|---|
| 👤 | Furkan Yıldız | [@yildizfurkan7](https://github.com/yildizfurkan7) |
| 👤 | Fatih Bülbül | [@FFFatih](https://github.com/FFFatih) |
| 👤 | İlker Adanur | [@ilkerAdanur](https://github.com/ilkerAdanur) |

---

<div align="center">MIT License · © 2026 Furkan Yıldız, Fatih Bülbül, İlker Adanur</div>
