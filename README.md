# KırpKanka

Tarayıcıda çalışan, yeniden kodlama yapmayan (`-c copy`) video kırpma aracı. React + TypeScript + Vite + FFmpeg.wasm.

## Çalıştırma
```bash
npm install
npm run dev      # geliştirme
npm run build    # dist/ üretir
```

## GitHub Pages
Repoyu GitHub'a yükle, Settings → Pages → Source: **GitHub Actions** seç. `main` dalına her push'ta otomatik yayınlanır.

## Notlar
- Stream copy kesimi anahtar karelere bağlıdır; başlangıç seçilenden biraz önce olabilir.
- Dosya tarayıcı belleğinde işlenir; 2 GB üstü desteklenmez.
- Önizleme tarayıcının codec desteğine bağlıdır (ör. bazı MKV/HEVC dosyaları önizlenemez).
