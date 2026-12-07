# EML Viewer & Converter

Open `.eml` mail files in VS Code as a readable mail, and convert **`.eml` ↔ `.html` both ways** without losing the original headers.

![Mail viewer](media/screenshot.png)

## Features

- **Mail viewer** – `.eml` files open as a mail: subject, from, to, cc, date, attachments and the rendered body.
  - Scripts in the mail never run (sandboxed, strict Content Security Policy).
  - Remote images are blocked until you click **Show images** (they can tell the sender you opened the mail).
  - Links open in your browser; click an attachment to save it.
  - **View Source** switches to the raw text editor; **Open in Mail Viewer** (editor title button) switches back.
- **EML → HTML** – one standalone `.html`: inline (`cid:`) images are embedded, and every original header is kept in a hidden `<meta>` tag.
- **HTML → EML** – headers come back byte for byte, embedded images become inline parts again, and a plain-text alternative is added. HTML files that never were mails get minimal headers (subject from `<title>`).

## How to use

| From | Do |
| --- | --- |
| Mail viewer | **Save as HTML** button |
| An `.html` file | the ✉ button in the editor title bar, or right-click → **Convert HTML to EML** |
| Explorer | right-click a `.eml` → **Convert EML to HTML** |
| Command Palette | **EML: Convert EML ↔ HTML** |

If you edit the HTML and want to convert it back, keep the grey header box at the top (`<!--emlconv:begin-->…<!--emlconv:end-->`): it holds the original headers.

## Settings

| Setting | Default | |
| --- | --- | --- |
| `emlconv.afterConvert` | `ask` | `ask`, `open`, `openExternal` (HTML in the browser), `nothing` |
| `emlconv.loadRemoteImages` | `false` | Show remote images without asking |

No Python or other tools needed. Works offline. UI in English and Korean.

---

## 한국어

`.eml` 메일 파일을 VS Code에서 메일 화면으로 보고, 원래 헤더를 잃지 않고 **`.eml` ↔ `.html`로 서로 변환**해요.

- `.eml`을 열면 메일 뷰어가 바로 떠요. 제목·보낸 사람·받는 사람·첨부파일·본문이 보이고, **HTML로 저장** / **원본 보기** 버튼이 있어요.
- `.html` 파일은 편집기 오른쪽 위 ✉ 버튼이나 우클릭 → **HTML → EML로 변환**으로 다시 메일 파일로 만들어요.
- 메일 속 스크립트는 실행되지 않고, 외부 이미지는 **이미지 표시**를 누르기 전까지 막혀요.
- 다시 eml로 바꿀 html이라면 맨 위 회색 헤더 박스는 지우지 마세요. 원래 헤더가 거기 들어 있어요.

## Releasing (maintainers)

Bump `version` in `package.json` and `CHANGELOG.md`, commit, then `git tag v<version> && git push origin main --tags`.
`.github/workflows/publish.yml` tests and publishes with Marketplace Trusted Publishing (no token).
