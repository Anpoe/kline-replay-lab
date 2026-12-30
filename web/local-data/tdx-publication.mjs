// Read the public release notice as text; never execute remote JavaScript.
export async function packagePublication(fetcher, signal) {
  const response = await fetcher('https://data.tdx.com.cn/vipdoc/_hsjdayinfo.js', {
    cache:'no-store', signal:AbortSignal.any([signal, AbortSignal.timeout(4500)])
  });
  if (!response.ok) throw new Error('无法确认通达信完整包发布时间，未自动下载');
  const stamp = (await response.text()).match(/window\.HSJDAY_SOFT_TIME\s*=\s*["'](\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})["']/);
  if (!stamp || !Number.isFinite(Date.parse(`${stamp[1]}T${stamp[2]}+08:00`))) throw new Error('通达信完整包公告格式异常，未自动下载');
  return stamp[1].replaceAll('-','');
}
