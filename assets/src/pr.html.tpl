<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>baseload pull request comment</title>
<link rel="stylesheet" href="common.css">
<style>
  body { width: 1000px; background: #0D1117; color: #E6EDF3; font-family: -apple-system, 'Segoe UI', Inter, system-ui, sans-serif; padding: 28px; }
  .bp-row { display: flex; gap: 14px; }
  .bp-ava { width: 40px; height: 40px; border-radius: 50%; overflow: hidden; flex: none; outline: 1px solid #30363D; }
  .bp-ava img { width: 40px; height: 40px; display: block; }
  .bp-box { flex: 1; border: 1px solid #30363D; border-radius: 8px; overflow: hidden; }
  .bp-head { background: #161B22; border-bottom: 1px solid #30363D; padding: 10px 16px; font-size: 14px; color: #8D96A0; }
  .bp-head b { color: #E6EDF3; font-weight: 600; }
  .bp-bot { display: inline-block; border: 1px solid #30363D; border-radius: 12px; padding: 0 7px; font-size: 12px; margin-left: 6px; color: #8D96A0; }
  .bp-body { padding: 16px 18px 18px; font-size: 15px; line-height: 1.55; }
  h3 { font-size: 19px; font-weight: 600; margin-bottom: 10px; }
  p { margin-bottom: 14px; }
  table { border-collapse: collapse; margin-bottom: 16px; font-size: 14px; }
  th, td { border: 1px solid #30363D; padding: 6px 13px; }
  th { font-weight: 600; background: #161B22; text-align: left; }
  td.n, th.n { text-align: right; font-variant-numeric: tabular-nums; }
  tr:nth-child(2n) td { background: #10151C; }
  .up { color: #FF7B72; font-weight: 700; }
  .bad { color: #FF7B72; }
  .good { color: #3FB950; }
  code { font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: 13px; background: #262C36; padding: 2px 6px; border-radius: 6px; }
  .bp-sum { color: #E6EDF3; margin: 4px 0 10px; font-weight: 600; }
  .bp-sub { font-size: 12px; color: #8D96A0; }
  .bp-check { margin-top: 16px; display: flex; align-items: center; gap: 10px; border: 1px solid #30363D; border-radius: 8px; padding: 12px 16px; font-size: 14px; }
  .bp-x { width: 18px; height: 18px; border-radius: 50%; background: #DA3633; color: #fff; display: grid; place-items: center; font-size: 12px; font-weight: 700; }
  .bp-check span.m { color: #8D96A0; }
</style>
</head>
<body>
<div class="bp-row">
  <div class="bp-ava"><img src="../logo.svg" alt=""></div>
  <div style="flex:1">
    <div class="bp-box">
      <div class="bp-head"><b>github-actions</b><span class="bp-bot">bot</span> commented</div>
      <div class="bp-body">
        <h3>baseload</h3>
        <p>{{LEAD}}</p>
        <table>
          <tr><th>Agent</th><th class="n">Before</th><th class="n">After</th><th class="n">Change</th><th class="n">Budget</th><th></th></tr>
          {{ROWS}}
        </table>
        <div class="bp-sum">What changed</div>
        <table>
          <tr><th class="n">Change</th><th>File</th><th></th></tr>
          {{CHANGES}}
        </table>
        <div class="bp-sub">Compared with <code>main</code>. Token counts are estimates.</div>
      </div>
    </div>
    <div class="bp-check"><div class="bp-x">&#x2715;</div><b>baseload</b><span class="m">Failing after 4s: Claude Code is over budget</span></div>
  </div>
</div>
</body>
</html>
