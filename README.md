# Luau Studio — Güvenli Okunabilirlik & Statik Deobfuscator

**Luau Studio**, içine sürükleyip bıraktığınız veya yapıştırdığınız `.luau` / `.lua` dosyalarını **kodun çalışma mantığını kesinlikle bozmadan** okunabilir hale getiren, %100 tarayıcı içi (çevrimdışı) çalışan gelişmiş bir statik analiz ve biçimlendirme aracıdır.

## Temel Özellikler

- **Tam Luau / Roblox Sözdizimi Desteği:** `--!strict`, `--!native`, `--!optimize`, `export type`, tip açıklamaları (`: number`, `?`, `::`), `@native` öznitelikleri, enterpolasyonlu dizeler (`` `merhaba {isim}` ``), satır içi `if ... then ... else ...` ifadeleri, `0b` ikili sayılar, `1_000_000` alt çizgili sayılar ve bileşik atamalar (`+=`, `..=`, `//=`).
- **%100 Güvenli (Anlam Koruyucu) Varsayılan Hat:**
  - **String Escape Çözücü:** `\104\101` ve `\x68` gibi gizlenmiş kaçış dizelerini yalnızca güvenli yazdırılabilir ASCII karakterleri için çözer; ham binary byte'lara (`>= 128` veya kontrol karakterleri) dokunmaz.
  - **Sayı Normalleştirme:** `0x2A`, `0b101010` gibi tam sayıları kayıpsız ondalık biçime çevirir.
  - **Tablo İndeks Sadeleştirme:** `obj["Method"]` → `obj.Method` ve `{ ["key"] = 1 }` → `{ key = 1 }`.
  - **Güvenli `;` Temizleyici:** Gereksiz noktalı virgülleri kaldırır; ancak sonraki token `(` ise Lua'nın belirsiz çağrı kuralı gereği `;` karakterini otomatik korur.
  - **Otomatik Bütünlük Doğrulayıcı:** Her işlem sonunda blok (`end`/`until`), parantez ve derleyici direktifi dengesini kontrol eder.
- **İsteğe Bağlı Statik Deobfuscation Pass'leri:**
  - Saf sabit ifade katlama (`(10 + 5)` → `15`, `("a" .. "b")` → `"ab"`).
  - Kapsam güvenli yerel değişken yeniden adlandırma (`lIlIl1I1`, `_0x4f2a`, `L_1_` → `localVar_1`).
- **Derin Analiz & IDE Araçları:** Gizleme skoru (0–100), Roblox `GetService` / `require` / URL çıkarımı, tıklanabilir Kod Haritası (Outline), satır bazlı Fark (Diff) görünümü, arama, koyu/açık tema ve tek tıkla `.luau` indirme.

## GitHub Pages ile Otomatik Yayınlama

Bu ZIP paketi `.github/workflows/deploy-pages.yml` dosyasını hazır olarak içerir.

1. GitHub'da yeni bir depo (repository) oluşturun.
2. Bu ZIP içindeki **tüm dosyaları ve `.github` klasörünü** deponuzun ana dizinine (`main` veya `master` dalına) yükleyin / push edin.
3. GitHub deponuzda **Settings → Pages** bölümüne gidin.
4. **Build and deployment → Source** seçeneğini **GitHub Actions** olarak seçin.
5. `main` veya `master` dalına her push yaptığınızda (veya **Actions** sekmesinden manuel tetiklediğinizde) site otomatik olarak GitHub Pages üzerinde yayınlanacaktır.

## Yerel Çalıştırma

Hiçbir kurulum veya derleme adımı gerekmez. `index.html` dosyasını doğrudan tarayıcıda açabilirsiniz.
