# Benimle Yaz · Null Pointer

**[Oğuz Can Köseoğlu](https://github.com/oguzcankoseoglu)** · Kenan Soylu · Evren Geydirici

Benimle Yaz suggests the next word in a Turkish sentence and extracts a short summary from a draft. It works in a local editor or a Chrome extension. We built the original extension for AçıkHack 2019.

[Türkçe](#türkçe) · [Kurulum](#kurulum) · [English](#english) · [API](#api-and-checks)

<picture>
  <source media="(max-width: 640px)" srcset="screenshots/editor-mobile.webp">
  <img src="preview.webp" width="100%" alt="Benimle Yaz, “martıların sesini” sözlerinden sonra üç seçenek sunuyor. Üçüncü öneri “duyuyordum”.">
</picture>

## Türkçe

Bir cümleye başlayın. **Kelime öner** ile üç olası devam arasından seçim yapın. **Özet çıkar** ile metnin öne çıkan cümlelerini ayrı bir alanda okuyun. **Alıntı ara** ile bir sözün geçtiği Vikisöz sayfasını arayın.

### Kurulum

Python 3.12 ile terminalde aşağıdaki komutları çalıştırın.

```sh
git clone https://github.com/oguzcankoseoglu/null-pointer-acik-hack.git
cd null-pointer-acik-hack
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r backend/requirements.txt
python backend/main.py
```

Windows PowerShell'de sanal ortamı `py -3.12 -m venv .venv` ile oluşturup `.venv\Scripts\Activate.ps1` ile etkinleştirin.

[Benimle Yaz'ı açın](http://127.0.0.1:5000/). **Örnek metinle başla** düğmesini deneyin. Önerileri görmek için Ctrl+Enter veya ⌘+Enter tuşlarına basın. Tab ile seçenekler arasında ilerleyin ve Enter ile birini metne ekleyin. İmleç bir sözcüğün içindeyse öneri sözcükten sonra eklenir. **Kelimeyi geri al** önceki metni ve imleç konumunu geri getirir.

**Dosya aç** ile 10.000 karaktere kadar bir UTF-8 `.txt` dosyası açabilirsiniz. Bir bölümü seçip **Seçimi özetle** düğmesine basın. **Özeti kopyala** ile yalnızca sonucu, **Kopyala** ile tüm metni alın. Çıkmadan önce **İndir** ile taslağınızı saklayın. Taslak otomatik olarak kaydedilmez.

### Chrome uzantısı

Chrome 127 veya daha yeni bir sürümde `chrome://extensions` sayfasını açın. **Geliştirici modu** seçeneğini etkinleştirin. **Paketlenmemiş öğe yükle** ile [chrome_extension](chrome_extension) klasörünü seçin. Yerel sunucuyu açık tutun.

Bir metin seçip uzantıyı açın ya da doğrudan uzantıya yazın. Öneriler ve özet bilgisayarınızda hazırlanır. Uzantı sayfadaki yazınızı değiştirmez. Düzenlediğiniz metni kopyalayıp istediğiniz yere yapıştırın. Yalnızca onayladığınız arama ifadesi Vikisöz'e gider. Sonuç, sözün kime ait olduğunu kanıtlamaz.

| Kısayol | İşlev |
| --- | --- |
| Ctrl+Space | Sonraki kelimeyi öner |
| Alt+S | Seçili metni özetle |
| Alt+P | Vikisöz aramasını onaya hazırla |

Çakışan kısayolları `chrome://extensions/shortcuts` sayfasından değiştirebilirsiniz.

## English

This fork of the [AçıkHack team project](https://github.com/Creskendoll/null-pointer-acik-hack) pairs a Turkish writing desk with a Chrome extension. Follow the [setup commands](#kurulum) above, keep the server running and open [the local app](http://127.0.0.1:5000/). No keys, GPU or trained checkpoint are needed.

Open a UTF-8 `.txt` file or paste a draft. Press Ctrl+Enter or ⌘+Enter at any word to continue the sentence there. Undo restores the previous text and caret. Select a passage to summarize just that section. Copy the summary separately or download the whole draft as plain text before closing the page.

For the extension, open `chrome://extensions` in Chrome 127+, enable **Developer mode**, choose **Load unpacked** and select the `chrome_extension` folder. Select text on a regular web page and open the toolbar popup or right-click menu. On restricted pages, paste into the popup. Copy the finished draft back when ready.

### What stays local

The extension reads a selection on request. Suggestions use Turkish word sequences from the [bundled corpus](backend/res/train.txt), giving priority to the last two words. Unfamiliar phrases can produce generic results. Summaries select up to three sentences from the input. The app does not save submitted text. A confirmed quote search sends the reviewed phrase to [Turkish Wikiquote](https://tr.wikiquote.org/). Check the linked page before attributing a quote.

### API and checks

Send a POST with UTF-8 `text/plain` or JSON containing exactly one field, such as `{"text":"Güzel bir"}`. The request limit is 64 KiB. The local service accepts loopback hostnames only. Errors return JSON with an `error` field.

| Endpoint | Character limit | Response |
| --- | ---: | --- |
| `/suggest` | 10,000 | `suggestions` holds up to three next-word choices. `prediction` holds a five-word continuation. |
| `/summary` | 10,000 | `summary` contains selected sentences in reading order. |
| `/paraphrase` | 300 | The legacy route returns a candidate Wikiquote page title in `paraphrase`. Calling it sends the query online. |

Run these from the repository root with the Python environment active and Node.js 22.18+ or 24+ installed. The extension includes a copy of `backend/public/draft.mjs` so it can be loaded independently. Update both copies together. A test checks they agree.

```sh
python -m unittest -v backend.test_api
node --test chrome_extension/test/*.cjs
```

### Optional experiments

- For the recurrent model, install `tensorflow>=2.18,<2.21` in a separate Python environment. Run `python backend/tensor_tr.py --train 1 --prompt "Sait Faik"` to train and save weights under `backend/models`. Omit `--train 1` to reuse them.
- To try masked word completion, install `torch`, `transformers` and `safetensors` and run `python backend/bert.py "Benim en [MASK] sevdiğim şey."`. The first run downloads [a pinned revision of multilingual BERT](https://huggingface.co/google-bert/bert-base-multilingual-cased/tree/3f076fdb1ab68d5b2880cb87a0886f315b8146f8). The experiment loads SafeTensors weights and disables remote model code.
- The standalone C text filter reads from standard input. Compile it with `cc -std=c11 backend/punctuation_deleter.c -o sentences` and run `./sentences < input.txt > sentences.txt` with distinct file names.

The local server uses the corpus directly. Keep it on loopback for personal use. Older revisions contained development TLS material. Treat those keys as public and replace any copies still in use.

[MIT license](LICENSE) · [Original extension template](https://github.com/meacer/deasciifier) · [DM Sans](backend/public/fonts/dmsans-OFL.txt) · [Source Serif 4](backend/public/fonts/sourceserif4-OFL.txt)
