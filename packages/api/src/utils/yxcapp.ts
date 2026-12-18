/** yxcapp.cn 请求头模板（Cookie 由当前账号凭证设置提供） */
export function buildYxcappHeaders(cookie: string): Record<string, string> {
  return {
    'Accept': 'application/json, text/plain, */*',
    'Content-Type': 'application/json;charset=UTF-8',
    'Origin': 'https://pc.yxcapp.cn',
    'Referer': 'https://pc.yxcapp.cn/',
    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36',
    'Cookie': cookie,
  }
}
