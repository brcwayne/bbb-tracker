# BBB tasarım rehberi

Her arayüz değişikliğinden **önce** okunur; değişiklikten **sonra** ekran görüntüsüyle denetlenir.
Bekçiler: `app/src/tokens.test.ts` (ölçek), `app/scripts/ui-audit.mjs` (gerçek çizim).

## Konum ve seçilen sistem
Tek/iki kullanıcılı kişisel finans defteri. Telefonda PWA, bilgisayarda geniş tablolar. Svelte 5, bileşen kütüphanesi yok.
Veri yoğun: tablo, tutar, filtre, form.

**Omurga: IBM Carbon** (boşluk ölçeği, 2x grid, kırılımlar, yazı ölçeği). Ölçü sayıları yalnız Carbon'dan gelir.
Diğer rehberlerden yalnız Carbon'un söylemediği davranış ilkeleri alınır, **ölçü alınmaz** (iki ölçek karışmasın).

| Kaynak | Neden omurga değil | Alınan ilke |
|---|---|---|
| [Ant Design](https://ant.design/docs/spec/layout/) | 24 sütun, 1440 masaüstü yönetim paneli odaklı | Sabit oluk, dinamik alanı baştan belirle |
| [Atlassian](https://atlassian.design/foundations/spacing/) | 8px taban Carbon ile örtüşür, grid/kırılım bu sayfada yok | Yakın olan ilişkilidir; optik düzeltme de ölçek basamağıyla yapılır |
| **[Carbon](https://www.carbondesignsystem.com/building-blocks/foundations/spacing/overview)** | **Seçildi**: 2/4/8 katları, yoğun veri için küçük basamaklar, "productive" yazı | tümü |
| [Fluent 2](https://fluent2.microsoft.design/layout) | 4px rampa 6/10 gibi ara değerlerle geniş, çoğaltır | Dokunma hedefi 44; yeniden konumla, akıt, gizle |
| [Material 3](https://m3.material.io/foundations/layout/canonical-examples/overview) | Kendi bileşen dili ve yuvarlak görünümü V3 ile çatışır | Yerleşim kalıpları: besleme, liste-ayrıntı, destek bölmesi (üçte iki + üçte bir) |
| [Apple HIG](https://developer.apple.com/design/human-interface-guidelines/layout) | Yerel platform kuralları, web ölçeği vermez | Önemli olan üstte ve başta; boyut sınıfına göre karar; yazı büyümesine dayan; güvenli alan |

## Token'lar (`app/src/tokens.css` tek kaynak)
Boşluk, yazı, köşe, kontrol boyu için ham `px/rem` yazılmaz. İstisna: `0`, `1px` kıl çizgi, `em`, SVG `<text>` çizim birimi.
Token'lar rem'dir; V2/V3'te kök yazı kullanıcı seçimiyle 16/18/20px olur ve her şey birlikte büyür. Aşağıdaki sayılar 16px kök içindir.

- **Boşluk** `--space-01…12`: 2, 4, 8, 12, 16, 24, 32, 40, 48, 64, 80, 96
- **Yazı** `--font-N`: 12, 14, 16, 18, 20, 24, 28, 32, 36, 42, 48, 54, 60, 68, 76. En küçük 12.
- **Köşe** `--radius-sm 4` (düğme, girdi), `-md 8` (kart), `-lg 16` (çekmece), `-full`. V3 köşeyi ve gölgeyi sıfırlar.
- **Kontrol** `--control-sm 32`, `-md 40`, `-lg 48`, `--touch-min 44px`, `--nav-clearance` (alt çubuk payı)

Ölçek yetmiyorsa önce bu dosya ve burası güncellenir; bileşende ham değer yazılmaz.

## Grid ve yerleşim
| Aralık | Sütun | Oluk | Kenar | Kalıp |
|---|---|---|---|---|
| < 672 | 4 (pratikte tek) | 16 | 16 | tek sütun, üst üste |
| 672–1055 | 8 | 16 | 16 | ikili kartlar; geniş tablo kendi içinde kayar |
| ≥ 1056 | 16 | 16 | 16 | ana içerik 2/3 + destek 1/3 |
| ≥ 1312 | 16 | 16 | 16 | okuma genişliği sınırlı, ortalı |

İzinli medya sorguları: `max-width: 671px`, `max-width: 1055px`, `min-width: 672px`, `min-width: 1056px`, `min-width: 1312px`.
(CSS değişkeni medya sorgusunda çalışmaz; sayı yazılır.) Grid sütunu `minmax(0, 1fr)` ile yazılır, yoksa uzun tutar sayfayı taşırır.

## Hizalama
- Sayfada görünür ortak sol çizgi; kart içi metin kartın iç boşluğuna yaslanır.
- Metin sola, tutar sağa; tutarlar `tabular-nums` (`.num`).
- İkon ve metin ortadan hizalanır. Aynı satırdaki kontroller aynı boydadır.

## Görsel hiyerarşi
- Her ekranda **tek** büyük rakam (sayfanın cevabı), sonra dağılım, sonra liste.
- Hiyerarşi boyut ve boşlukla; renk yalnız anlam (kâr/zarar) ve sayfa kimliği için.
- Uyarı ve denetimler cevabın önüne geçmez.

## Boşluk ilkeleri
- İlişkili: 4–8. Grup içi: 12–16. Bölümler arası: 24–32. Sayfa ana blokları: 48.
- Başlık üstündeki boşluk altındakinden büyüktür.
- Yoğun tablo olabilir, yoğun sayfa olmaz. Önce boşluk, sonra çizgi, en son kutu.

## Mobil
- Yatay sayfa kayması sıfır. Geniş tablo kendi kabında kayar (`overflow-x: auto`).
- Kontrol en az 32 (dokunmatikte otomatik), ana eylem ve gezinme 44.
- Yan yana üç büyük tutar koyma; satır/sütunu çevir.
- Alt çubuk içeriği örtmez (`--nav-clearance`), güvenli alan (`env(safe-area-inset-*)`) korunur.

## Renk
Bu rehber renk seçmez. Renkler Sanzo Wada kombinasyonlarından (dictionaryofcolorcombinations.com; `wada-colours` skill).
V3 "Levha": krem zemin (#f5ecc2), renk karoları, sayfa dörtlüleri `app/src/lib/v3/levha.ts`. Net kontrast; soluk/sisli yok.
Renkli zeminde yazı zeminin mürekkebini miras alır.

## Denetim
```bash
cd app && npx vite --port 5233 --strictPort      # ayrı terminalde / arka planda
node scripts/ui-audit.mjs --out /tmp/ui --modes v4,v3,v2,classic --widths 390,1280
node scripts/ui-sheet.mjs /tmp/ui v3-390- /tmp/ui/v3-390.png 7
```
Ölçüm temiz olsa da görüntülere **bakılır**: üst üste binen rakam ve soluk yazıyı ölçüm yakalamaz.
Bak: hizalama, boşluk, hiyerarşi, telefon. Bilinen ve kabul edilen: veri büyüklüğünü gösteren küçük karolar/çubuklar ve tablo satır ikonları 32'den küçük olabilir.
Dikkat: yerel önizlemede formdan kaydedilen her şey `data/`'ya yazılır; denetimde form gönderme.

## V4 "Cam" (Apple HIG)
`app/src/v4.css`, `html[data-look='v3'][data-skin='glass']`. V3'ün sayfa yapısını kullanır; V3'ü değiştirmez.
Kaynak: [HIG Materials](https://developer.apple.com/design/human-interface-guidelines/materials).
- Cam (Liquid Glass) **yalnız** denetim ve gezinme katmanında: üst çubuk, alt çubuk, düğmeler. İçerikte cam yok; standart (opak ağırlıklı) malzeme.
- Cam az kullanılır; yazı üstünde okunurluk önce gelir. "Saydamlığı azalt" ve "karşıtlığı artır" tercihinde opak olur.
- Köşe: küçük denetim hap (`--radius-full`), büyük karo/alan `--radius-lg`, kart `--radius-xl`. Boşluk ölçeği aynı (8'lik ızgara).
- Arka plan renk alanları sayfanın Wada dörtlüsü (`--p1…--p4`).
- Web'de gerçek Liquid Glass yoktur; bulanıklık + doygunluk + ışık kenarıyla yaklaşıktır.
- Telefonda (<672) üst çubuk tek satırdır; para birimi, dönem, tasarım ve tema "Ayarlar" düğmesinin altındadır. Fiyat eskiyse düğmede ⚠ görünür.
