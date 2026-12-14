window.__ModuleLoader__.load({
  id: 'dsh-zhipu-quota',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useRef, useCallback } = React;

    const API = 'zhipu-quota';
    /** Shared by the sidebar entry and the main panel it opens. */
    const PANEL_ID = 'zhipu-quota';
    const TITLE = '智谱 GLM 额度';

    const T = {
      bar: 'var(--dsw-alias-bg-layer-2)',
      layer1: 'var(--dsw-alias-bg-layer-1)',
      layer2: 'var(--dsw-alias-bg-layer-2)',
      border: 'var(--dsw-alias-border-l1)',
      strongBorder: 'var(--dsw-alias-border-l2)',
      primary: 'var(--dsw-alias-label-primary)',
      secondary: 'var(--dsw-alias-label-secondary)',
      tertiary: 'var(--dsw-alias-label-tertiary)',
      caption: 'var(--dsw-alias-label-caption)',
      error: 'var(--dsw-alias-state-error-primary)',
      warn: 'var(--dsw-alias-state-warn-primary)',
      success: 'var(--dsw-alias-state-success-primary)',
      brand: 'var(--dsw-alias-brand-primary)',
      inputBg: 'var(--dsw-alias-bg-layer-2)',
    };

    const CARD = { border: '1px solid ' + T.border, borderRadius: 12, background: T.layer1, padding: '16px 18px' };
    const LABEL = { fontSize: 11, color: T.tertiary, letterSpacing: 0.6, textTransform: 'uppercase' };

    function fmtCny(value) {
      if (value === null || value === undefined || !Number.isFinite(value)) return '—';
      return '¥' + value.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    /** Token counts in 万 / 亿, the unit Zhipu's console uses. */
    function fmtTokens(value) {
      if (value === null || value === undefined || !Number.isFinite(value)) return '—';
      const abs = Math.abs(value);
      if (abs >= 100000000) return (value / 100000000).toFixed(2) + ' 亿';
      if (abs >= 10000) {
        const scaled = (value / 10000).toFixed(1).replace(/\.0$/, '');
        return scaled + ' 万';
      }
      return Math.round(value).toLocaleString('zh-CN');
    }

    function fmtCount(value) {
      if (value === null || value === undefined || !Number.isFinite(value)) return '—';
      return Math.round(value).toLocaleString('zh-CN') + ' 次';
    }

    function fmtPct(value) {
      if (value === null || value === undefined || !Number.isFinite(value)) return '—';
      if (value > 99.9 && value < 100) return (Math.round(value * 100) / 100) + '%';
      return (Math.round(value * 10) / 10) + '%';
    }

    function fmtDays(value) {
      if (value === null || value === undefined || !Number.isFinite(value)) return '—';
      if (value > 3650) return '10 年以上';
      if (value >= 365) return (value / 365).toFixed(1) + ' 年';
      if (value >= 60) return Math.round(value) + ' 天';
      if (value >= 10) return value.toFixed(0) + ' 天';
      return (Math.round(value * 10) / 10) + ' 天';
    }

    function daysUntil(iso) {
      if (!iso) return null;
      const target = Date.parse(iso);
      if (!Number.isFinite(target)) return null;
      return (target - Date.now()) / 86400000;
    }

    function fmtDate(iso) {
      if (!iso) return null;
      return iso.slice(0, 10);
    }

    function daysLeftColor(days) {
      if (days === null) return T.primary;
      return days < 7 ? T.error : days < 30 ? T.warn : T.primary;
    }

    function Bar({ value, max, color, height }) {
      const pct = max && max > 0 && typeof value === 'number' ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
      return h('div', { style: { height: height || 8, borderRadius: 999, background: T.bar, overflow: 'hidden' } },
        h('div', { style: { width: pct + '%', height: '100%', background: color || T.brand, borderRadius: 999, transition: 'width .3s ease' } }));
    }

    function Stat({ label, value, sub, color, hint }) {
      return h('div', { style: CARD },
        h('div', { style: LABEL }, label),
        h('div', { style: { fontSize: 28, fontWeight: 650, color: color || T.primary, lineHeight: 1.25, marginTop: 6, letterSpacing: '-0.02em' } }, value),
        sub ? h('div', { style: { fontSize: 12, color: T.secondary, marginTop: 4 } }, sub) : null,
        hint ? h('div', { style: { fontSize: 11, color: T.caption, marginTop: 2 } }, hint) : null);
    }

    function Row({ label, value, muted, last }) {
      return h('div', {
        style: {
          display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 16,
          padding: '9px 0', borderTop: last ? 'none' : '1px solid ' + T.border, fontSize: 13,
        },
      },
        h('span', { style: { color: T.secondary } }, label),
        h('span', { style: { color: muted ? T.tertiary : T.primary, fontWeight: 500, whiteSpace: 'nowrap' } }, value));
    }

    function PackageRow({ pkg, last }) {
      const leftPct = pkg.total && pkg.remaining !== null ? Math.max(0, Math.min(100, (pkg.remaining / pkg.total) * 100)) : null;
      const usedPct = leftPct === null ? null : Math.max(0, Math.min(100, 100 - leftPct));
      const color = usedPct === null ? T.brand : usedPct >= 90 ? T.error : usedPct >= 70 ? T.warn : T.success;
      const days = daysUntil(pkg.expiresAt);
      const isToken = pkg.unit === 'token';
      const detail = isToken
        ? fmtTokens(pkg.remaining) + ' / ' + fmtTokens(pkg.total) + ' tokens'
        : fmtCount(pkg.remaining) + ' / ' + fmtCount(pkg.total);
      return h('div', { style: { padding: '10px 0', borderTop: last ? 'none' : '1px solid ' + T.border } },
        h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 6 } },
          h('div', { style: { flex: 1, minWidth: 0, fontSize: 13, color: T.primary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: pkg.name },
            pkg.name),
          h('div', { style: { fontSize: 12, color: T.secondary, whiteSpace: 'nowrap' }, title: detail },
            leftPct === null ? detail : '剩 ' + fmtPct(leftPct)),
          h('div', { style: { fontSize: 11, color: T.caption, whiteSpace: 'nowrap', minWidth: 96, textAlign: 'right' } },
            days === null ? '—' : (days > 400 ? fmtDate(pkg.expiresAt) : '还剩 ' + fmtDays(days)))),
        usedPct !== null
          ? h(Bar, { value: usedPct, max: 100, color, height: 6 })
          : null,
        h('div', { style: { fontSize: 11, color: T.caption, marginTop: 5, display: 'flex', gap: 10 } },
          pkg.models ? h('span', { style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, pkg.models) : h('span', { style: { flex: 1 } }),
          h('span', { style: { whiteSpace: 'nowrap' } }, detail)));
    }

    function SettingsForm({ status, onSaved }) {
      const [apiKey, setApiKey] = useState('');
      const [saving, setSaving] = useState(false);
      const [error, setError] = useState(null);
      async function save() {
        if (!apiKey.trim()) { setError('先粘贴一个 Key'); return; }
        setSaving(true); setError(null);
        try {
          const res = await fetch(API + '/key', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ apiKey: apiKey.trim() }),
          });
          const payload = await res.json().catch(() => null);
          if (!res.ok || (payload && payload.error)) throw new Error((payload && payload.error && payload.error.message) || ('HTTP ' + res.status));
          setApiKey('');
          onSaved(payload);
        } catch (e) {
          setError(String(e && e.message ? e.message : e));
        } finally { setSaving(false); }
      }
      async function clearAll() {
        setSaving(true); setError(null);
        try {
          const res = await fetch(API + '/key', { method: 'DELETE' });
          const payload = await res.json().catch(() => null);
          if (!res.ok) throw new Error('HTTP ' + res.status);
          onSaved(payload);
        } catch (e) { setError(String(e && e.message ? e.message : e)); }
        finally { setSaving(false); }
      }
      const input = { width: '100%', boxSizing: 'border-box', padding: '9px 11px', borderRadius: 8, border: '1px solid ' + T.strongBorder, background: T.inputBg, color: T.primary, fontSize: 13, outline: 'none' };
      const label = { display: 'block', fontSize: 12, color: T.secondary, marginBottom: 6 };
      const btn = { padding: '7px 16px', borderRadius: 8, cursor: saving ? 'default' : 'pointer', fontSize: 13, fontWeight: 500 };
      return h('div', null,
        h('label', { style: label },
          '智谱 API Key',
          status && status.configured
            ? h('span', { style: { color: T.tertiary, marginLeft: 8 } }, '已配置 ' + (status.masked || ''))
            : h('span', { style: { color: T.tertiary, marginLeft: 8 } }, '用于读余额与资源包'),
          h('input', {
            type: 'password', value: apiKey, autoComplete: 'off', spellCheck: false,
            placeholder: '粘贴智谱 API Key', onChange: (e) => setApiKey(e.target.value),
            style: { ...input, marginTop: 2 },
          })),
        error ? h('div', { style: { color: T.error, fontSize: 12, marginTop: 12 } }, error) : null,
        h('div', { style: { display: 'flex', gap: 10, marginTop: 18 } },
          h('button', { onClick: save, disabled: saving, style: { ...btn, background: T.brand, color: '#fff', border: '1px solid ' + T.brand } }, saving ? '保存中…' : '保存'),
          h('button', { onClick: clearAll, disabled: saving, style: { ...btn, background: 'transparent', color: T.error, border: '1px solid ' + T.border } }, '清除 Key')),
        h('div', { style: { fontSize: 11, color: T.caption, marginTop: 14, lineHeight: 1.7 } },
          'Key 只写进本机 DSH 凭据库（ZHIPU_API_KEY），不落在插件配置里，页面本身读不到明文。'));
    }

    // ---------------------------------------------------------------------
    // Main panel page
    // ---------------------------------------------------------------------

    function QuotaPage() {
      const [status, setStatus] = useState(null);
      const [data, setData] = useState(null);
      const [error, setError] = useState(null);
      const [loading, setLoading] = useState(true);
      const [showSettings, setShowSettings] = useState(false);
      const aliveRef = useRef(true);

      const load = useCallback(async () => {
        try {
          const [statusRes, overviewRes] = await Promise.all([
            fetch(API + '/status').then((r) => r.json()).catch(() => null),
            fetch(API + '/overview').then((r) => r.json()).catch((e) => ({ error: { message: String(e) } })),
          ]);
          if (!aliveRef.current) return;
          setStatus(statusRes);
          if (overviewRes && overviewRes.error) {
            setError(overviewRes.error.message || '加载失败');
            setData(null);
          } else {
            setError(null);
            setData(overviewRes);
          }
        } catch (e) {
          if (aliveRef.current) setError(String(e && e.message ? e.message : e));
        } finally {
          if (aliveRef.current) setLoading(false);
        }
      }, []);

      useEffect(() => {
        aliveRef.current = true;
        load();
        const timer = setInterval(load, 60000);
        return () => { aliveRef.current = false; clearInterval(timer); };
      }, [load]);

      // A page with no key yet opens straight into the form.
      useEffect(() => {
        if (status && !status.configured) setShowSettings(true);
      }, [status]);

      const configured = status && status.configured;
      const account = data && data.account ? data.account : null;
      const packages = data && Array.isArray(data.packages) ? data.packages : [];
      const totals = data && data.totals ? data.totals : null;
      const burn = data && data.burn ? data.burn : { samples: 0, daysLeft: null, tokensPerDay: null, source: null };
      const plan = data && data.plan ? data.plan : null;

      const tokenPct = totals && typeof totals.tokenPct === 'number' ? totals.tokenPct : null;
      const usedPct = tokenPct === null ? null : Math.max(0, Math.min(100, 100 - tokenPct));
      const barColor = usedPct === null ? T.brand : usedPct >= 90 ? T.error : usedPct >= 70 ? T.warn : T.success;
      const soonestDays = totals ? daysUntil(totals.soonestExpiry) : null;

      const burnLabel = burn.daysLeft === null ? '采样中'
        : burn.daysLeft === Infinity || burn.daysLeft > 3650 ? '10 年以上'
          : fmtDays(burn.daysLeft);
      const burnHint = burn.daysLeft === null
        ? '需积累 ≥30 分钟实测数据'
        : burn.tokensPerDay !== null ? '按 ' + burn.source + ' ' + fmtTokens(burn.tokensPerDay) + '/天' : null;

      const subtitle = account
        ? [totals ? totals.packageCount + ' 个资源包' : null, account.creditStatus === 'NOT_OPEN' ? '未开通信用额度' : null].filter(Boolean).join(' · ')
        : '查看智谱 GLM 的余额、资源包与消耗速度';

      const header = h('div', { style: { display: 'flex', alignItems: 'flex-start', gap: 12, marginBottom: 20 } },
        h('div', { style: { flex: 1, minWidth: 0 } },
          h('div', { style: { fontSize: 19, fontWeight: 650, color: T.primary, letterSpacing: '-0.01em' } }, TITLE),
          h('div', { style: { fontSize: 12, color: T.tertiary, marginTop: 4 } }, subtitle)),
        h('div', { style: { display: 'flex', gap: 8, flexShrink: 0 } },
          data && data.fetchedAt
            ? h('div', { style: { fontSize: 11, color: T.caption, alignSelf: 'center', marginRight: 4 } },
              '更新于 ' + new Date(data.fetchedAt).toLocaleTimeString('zh-CN', { hour12: false }))
            : null,
          h('button', {
            onClick: load, title: '立即刷新',
            style: { background: 'transparent', border: '1px solid ' + T.border, borderRadius: 8, padding: '6px 12px', cursor: 'pointer', color: T.secondary, fontSize: 12 },
          }, '刷新'),
          h('button', {
            onClick: () => setShowSettings(!showSettings),
            style: {
              background: showSettings ? T.layer2 : 'transparent', border: '1px solid ' + T.border, borderRadius: 8,
              padding: '6px 12px', cursor: 'pointer', color: showSettings ? T.primary : T.secondary, fontSize: 12,
            },
          }, '密钥设置')));

      const body = [];

      if (loading && !data) {
        body.push(h('div', { key: 'loading', style: { ...CARD, color: T.tertiary, fontSize: 13 } }, '正在读取智谱 GLM 额度…'));
      } else if (!configured) {
        body.push(h('div', { key: 'empty', style: { ...CARD, lineHeight: 1.8 } },
          h('div', { style: { fontSize: 14, fontWeight: 600, color: T.primary, marginBottom: 6 } }, '还没有配置智谱 API Key'),
          h('div', { style: { fontSize: 13, color: T.secondary } },
            '1. 打开 ',
            h('a', { href: 'https://bigmodel.cn/usercenter/proj-mgmt/apikeys', target: '_blank', rel: 'noreferrer', style: { color: T.brand } }, '智谱开放平台 → API Keys'),
            ' 复制一个 Key；'),
          h('div', { style: { fontSize: 13, color: T.secondary } }, '2. 点右上角「密钥设置」粘进去保存；'),
          h('div', { style: { fontSize: 13, color: T.secondary } }, '3. 页面每 60 秒刷新一次，余额与资源包实时同步。')));
      } else if (error && !account) {
        const networkLike = /failed|timeout|unreachable|ECONN|socket|TLS|CONNECT|ENOTFOUND/i.test(error);
        body.push(h('div', { key: 'error', style: { ...CARD, borderColor: T.error } },
          h('div', { style: { fontSize: 13, fontWeight: 600, color: T.error, marginBottom: 6 } }, '读取失败'),
          h('div', { style: { fontSize: 12, color: T.secondary, wordBreak: 'break-all', lineHeight: 1.7 } }, error),
          networkLike ? h('div', { style: { fontSize: 12, color: T.tertiary, marginTop: 8, lineHeight: 1.7 } },
            '宿主进程连不上 open.bigmodel.cn：插件会先试直连，再试 HTTPS_PROXY 里的代理。网络恢复后点「刷新」。') : null,
          h('button', {
            onClick: load,
            style: { marginTop: 12, background: T.brand, color: '#fff', border: '1px solid ' + T.brand, borderRadius: 8, padding: '6px 14px', cursor: 'pointer', fontSize: 12 },
          }, '重试')));
      } else if (account) {
        // headline numbers
        body.push(h('div', { key: 'stats', style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 } },
          h(Stat, {
            label: '资源包剩余',
            value: totals ? fmtTokens(totals.tokenRemaining) : '—',
            sub: totals && totals.tokenTotal > 0 ? '共 ' + fmtTokens(totals.tokenTotal) + ' tokens · 剩 ' + fmtPct(tokenPct) : '暂无 token 类资源包',
            color: tokenPct !== null && tokenPct <= 10 ? T.error : T.primary,
          }),
          h(Stat, {
            label: '账户余额',
            value: fmtCny(account.availableBalance),
            sub: '充值 ' + fmtCny(account.rechargeAmount) + ' · 赠送 ' + fmtCny(account.giveAmount),
            color: account.availableBalance !== null && account.availableBalance <= 0 ? T.secondary : T.primary,
            hint: account.frozenBalance ? '冻结 ' + fmtCny(account.frozenBalance) : null,
          }),
          h(Stat, {
            label: '预计可用',
            value: burnLabel,
            sub: burn.exhaustDate ? '约 ' + burn.exhaustDate + ' 用完' : (burn.source || '按实测消耗推算'),
            hint: burnHint,
            color: burn.daysLeft === null ? T.secondary : daysLeftColor(burn.daysLeft),
          })));

        // token quota progress
        if (totals && totals.tokenTotal > 0 && tokenPct !== null) {
          body.push(h('div', { key: 'progress', style: { ...CARD, marginTop: 12 } },
            h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 10 } },
              h('div', { style: LABEL }, '资源包使用进度'),
              h('div', { style: { fontSize: 12, color: T.secondary } },
                fmtTokens(totals.tokenTotal - totals.tokenRemaining) + ' / ' + fmtTokens(totals.tokenTotal) + ' 已用')),
            h(Bar, { value: usedPct, max: 100, color: barColor, height: 10 }),
            h('div', { style: { display: 'flex', justifyContent: 'space-between', fontSize: 11, color: T.caption, marginTop: 8 } },
              h('span', null, '已用 ' + fmtPct(usedPct) + ' · 剩余 ' + fmtPct(tokenPct)),
              h('span', null, soonestDays !== null ? '最近到期 ' + fmtDate(totals.soonestExpiry) + '（还剩 ' + fmtDays(soonestDays) + '）' : '无到期日'))));
        }

        // packages
        if (packages.length) {
          body.push(h('div', { key: 'packages', style: { ...CARD, marginTop: 12 } },
            h('div', { style: { ...LABEL, marginBottom: 4 } }, '资源包（' + packages.length + '）'),
            packages.map((pkg, i) => h(PackageRow, { key: pkg.id || i, pkg, last: i === packages.length - 1 }))));
        } else if (data.packagesError) {
          body.push(h('div', { key: 'packages-error', style: { ...CARD, marginTop: 12, color: T.tertiary, fontSize: 12.5, lineHeight: 1.7 } },
            '资源包读取失败：' + data.packagesError));
        }

        // account detail
        body.push(h('div', { key: 'account', style: { ...CARD, marginTop: 12 } },
          h('div', { style: { ...LABEL, marginBottom: 4 } }, '账户余额'),
          h(Row, { label: '可用余额', value: fmtCny(account.availableBalance) }),
          h(Row, { label: '充值总额', value: fmtCny(account.rechargeAmount) }),
          h(Row, { label: '赠送总额', value: fmtCny(account.giveAmount) }),
          h(Row, { label: '累计消费', value: fmtCny(account.totalSpendAmount) }),
          h(Row, { label: '今日消费', value: account.todaySpendAmount !== null ? fmtCny(account.todaySpendAmount) : '—', muted: account.todaySpendAmount === null }),
          h(Row, { label: '信用额度', value: account.creditStatus === 'NOT_OPEN' ? '未开通' : (account.creditStatus || '—'), muted: true, last: true })));

        // burn rate
        body.push(h('div', { key: 'burn', style: { ...CARD, marginTop: 12 } },
          h('div', { style: { ...LABEL, marginBottom: 4 } }, '消耗速度（实测）'),
          h(Row, { label: '测量窗口', value: burn.measuredHours ? burn.measuredHours + ' 小时 · ' + burn.samples + ' 个采样' : '采样中' }),
          h(Row, { label: '日均消耗', value: burn.tokensPerDay ? fmtTokens(burn.tokensPerDay) + ' tokens' : '—', muted: !burn.tokensPerDay }),
          h(Row, { label: '按此速度可用', value: burnLabel, muted: burn.daysLeft === null }),
          h(Row, { label: '预计用完', value: burn.exhaustDate || '—', muted: !burn.exhaustDate, last: true }),
          burn.daysLeft === null
            ? h('div', { style: { fontSize: 11.5, color: T.caption, marginTop: 8, lineHeight: 1.7 } },
              '智谱没有公开的用量查询接口：这个速度是插件自己记录的剩余额度采样算出来的，页面开着（或宿主进程在跑）时每 3 分钟记一次，积累 30 分钟后出结果。')
            : null));

        // GLM Coding Plan (only subscribers have it)
        if (plan && plan.limits.length) {
          body.push(h('div', { key: 'plan', style: { ...CARD, marginTop: 12 } },
            h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 10 } },
              h('div', { style: LABEL }, 'GLM Coding Plan' + (plan.level ? ' · ' + plan.level : '')),
              h('div', { style: { fontSize: 12, color: T.secondary } }, plan.limits.length + ' 个窗口')),
            plan.limits.map((limit, i) => h('div', { key: i, style: { padding: '8px 0', borderTop: i === 0 ? 'none' : '1px solid ' + T.border } },
              h('div', { style: { display: 'flex', justifyContent: 'space-between', fontSize: 12, color: T.secondary, marginBottom: 6 } },
                h('span', null, '窗口 ' + (i + 1) + (limit.resetAt ? ' · ' + new Date(limit.resetAt).toLocaleString('zh-CN', { hour12: false }) + ' 重置' : '')),
                h('span', null, (limit.used !== null ? Math.round(limit.used) : '—') + ' / ' + (limit.total !== null ? Math.round(limit.total) : '—'))),
              h(Bar, { value: limit.pct, max: 100, color: limit.pct !== null && limit.pct >= 90 ? T.error : limit.pct !== null && limit.pct >= 70 ? T.warn : T.success, height: 6 })))));
        }

        body.push(h('div', { key: 'foot', style: { marginTop: 16, fontSize: 11, color: T.caption, lineHeight: 1.8 } },
          '数据来自 open.bigmodel.cn（账户报告、资源包列表），由宿主进程代理请求；每 60 秒自动刷新一次。'
          + (data.transport ? ' 当前链路：' + (data.transport === 'proxy' ? '代理' : '直连') + '。' : '')));
      }

      if (showSettings) {
        body.push(h('div', { key: 'settings', style: { ...CARD, marginTop: 12 } },
          h('div', { style: { fontSize: 13, fontWeight: 600, color: T.primary, marginBottom: 14 } }, '智谱密钥设置'),
          h(SettingsForm, { status, onSaved: (nextStatus) => { setStatus(nextStatus); load(); } })));
      }

      return h('div', { style: { height: '100%', overflowY: 'auto', background: 'transparent' } },
        h('div', { style: { maxWidth: 900, margin: '0 auto', padding: '28px 28px 56px' } },
          header,
          body));
    }

    function QuotaIcon({ size }) {
      const s = size || 18;
      return h('svg', {
        width: s, height: s, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
      },
        h('path', { d: 'M4 9.5 12 4l8 5.5' }),
        h('path', { d: 'M4 9.5v9L12 24' }),
        h('path', { d: 'M20 9.5v9L12 24' }),
        h('path', { d: 'M12 13.2 4.4 9.5M12 13.2l7.6-3.7M12 13.2V24' }));
    }

    return {
      inject: ['slots', 'layout'],
      apply(ctx) {
        // One entry in the sidebar's panel list, between 插件市场 and 自动化任务.
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 8.7,
          label: () => TITLE,
        }, QuotaIcon));
        // The page it opens in the main column.
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
        }, QuotaPage));

        // Do not leave the frame pointing at a page that no longer exists.
        return () => {
          const layout = ctx.layout;
          if (!layout || typeof layout.selectPanel !== 'function') return;
          const snapshot = layout.panelInfo && layout.panelInfo.getSnapshot
            ? layout.panelInfo.getSnapshot()
            : null;
          if (snapshot && snapshot.activePanelId === PANEL_ID) layout.selectPanel(null);
        };
      },
    };
  },
});
