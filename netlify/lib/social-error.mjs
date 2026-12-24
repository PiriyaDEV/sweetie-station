/** An error the Post to X page can explain. `code` picks the translated message; `detail` is the platform's own text. */
export class SocialError extends Error {
  constructor(code, { status = 502, detail = '' } = {}) {
    super(detail || code)
    this.code = code
    this.status = status
    this.detail = detail
  }
}
