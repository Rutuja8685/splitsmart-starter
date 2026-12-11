'use client';

import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabaseClient';

const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');

export default function Home() {
  const [session, setSession] = useState(null);
  const [checking, setChecking] = useState(true);
  const [groups, setGroups] = useState([]);
  const [groupId, setGroupId] = useState('');
  const [loadingGroups, setLoadingGroups] = useState(false);
  const [expenses, setExpenses] = useState([]);
  const [loadingExpenses, setLoadingExpenses] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [appError, setAppError] = useState('');
  const [text, setText] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authMsg, setAuthMsg] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setChecking(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  const loadGroups = async () => {
    setLoadingGroups(true);
    setAppError('');
    const { data, error } = await supabase.from('groups').select('*').order('created_at');
    setLoadingGroups(false);
    if (error) {
      setAppError('Could not load your groups: ' + error.message);
      return;
    }
    setGroups(data || []);
    if (data && data.length) {
      setGroupId((cur) => (data.find((g) => g.id === cur) ? cur : data[0].id));
    }
  };

  useEffect(() => {
    if (session) {
      loadGroups();
    } else {
      setGroups([]);
      setGroupId('');
    }
  }, [session]);

  useEffect(() => {
    if (!session || !groupId) {
      setExpenses([]);
      return;
    }
    setLoadingExpenses(true);
    setAppError('');
    supabase
      .from('expenses')
      .select('*')
      .eq('group_id', groupId)
      .order('created_at')
      .then(({ data, error }) => {
        setLoadingExpenses(false);
        if (error) {
          setAppError('Could not load expenses: ' + error.message);
          return;
        }
        setExpenses(data || []);
      });
  }, [session, groupId]);

  const signUp = async () => {
    setAuthMsg('');
    setAuthLoading(true);
    const { error } = await supabase.auth.signUp({ email, password });
    setAuthLoading(false);
    setAuthMsg(error ? error.message : 'Account created — you are signed in!');
  };

  const signIn = async () => {
    setAuthMsg('');
    setAuthLoading(true);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setAuthLoading(false);
    if (error) setAuthMsg(error.message);
  };

  const signOut = () => supabase.auth.signOut();

  const createGroup = async () => {
    const name = prompt('Name your group (e.g. Goa Trip):');
    if (!name || !name.trim()) return;
    setAppError('');
    const { data: g, error } = await supabase
      .from('groups')
      .insert({ name: name.trim(), created_by: session.user.id })
      .select()
      .single();
    if (error) {
      setAppError('Could not create group: ' + error.message);
      return;
    }
    const { error: memberErr } = await supabase
      .from('group_members')
      .insert({ group_id: g.id, user_id: session.user.id });
    if (memberErr) {
      setAppError('Could not join created group: ' + memberErr.message);
      return;
    }
    await loadGroups();
    setGroupId(g.id);
  };

  const joinGroup = async () => {
    const code = prompt('Enter the 6-character group code:');
    if (!code || !code.trim()) return;
    setAppError('');
    const { data, error } = await supabase.rpc('join_group', { code });
    if (error) {
      setAppError('Could not join group: ' + error.message);
      return;
    }
    await loadGroups();
    setGroupId(data);
  };

  const total = expenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);
  const currentGroup = groups.find((g) => g.id === groupId);

  const addExpense = async () => {
    const t = text.trim();
    if (!t || !groupId || submitting) return;
    setSubmitting(true);
    setAppError('');
    try {
      const res = await fetch('/api/split', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sentence: t }),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        setAppError('AI could not read that: ' + (data.error || 'Try something like "Lunch 250"'));
        setSubmitting(false);
        return;
      }
      const { data: rows, error } = await supabase
        .from('expenses')
        .insert({
          user_id: session.user.id,
          group_id: groupId,
          name: data.description || t,
          paid_by: 'You',
          amount: data.amount || 0,
        })
        .select();
      if (error) {
        setAppError('Could not save expense: ' + error.message);
        setSubmitting(false);
        return;
      }
      setExpenses((list) => [...list, rows[0]]);
      setText('');
    } catch (e) {
      setAppError('Network error while adding expense. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const removeExpense = async (id) => {
    setAppError('');
    const { error } = await supabase.from('expenses').delete().eq('id', id);
    if (error) {
      setAppError('Could not delete expense: ' + error.message);
      return;
    }
    setExpenses((list) => list.filter((e) => e.id !== id));
  };

  if (checking) {
    return (
      <main style={styles.page}>
        <style>{globalCss}</style>
        <div style={styles.card}>
          <div style={styles.centerState}>
            <span className="ss-spinner" />
            <span>Loading Rutuja&apos;s SplitSmart…</span>
          </div>
        </div>
      </main>
    );
  }

  if (!session) {
    return (
      <main style={styles.page}>
        <style>{globalCss}</style>
        <div style={styles.card}>
          <div style={styles.header}>
            <div style={styles.brand}>
              <div style={styles.logo}>💸</div>
              <div style={styles.title}>Rutuja&apos;s SplitSmart</div>
            </div>
          </div>
          <p style={styles.subtitle}>Sign in to split trips, rent, and meals from any phone.</p>
          <input
            style={styles.inputFull}
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Email"
          />
          <input
            style={styles.inputFull}
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password (6+ characters)"
          />
          <div style={styles.authRow}>
            <button style={styles.primaryBtn} onClick={signUp} disabled={authLoading}>
              {authLoading ? 'Please wait…' : 'Sign up'}
            </button>
            <button style={styles.secondaryBtn} onClick={signIn} disabled={authLoading}>
              Sign in
            </button>
          </div>
          {authMsg && <div style={styles.infoBanner}>{authMsg}</div>}
        </div>
      </main>
    );
  }

  return (
    <main style={styles.pageWithBar}>
      <style>{globalCss}</style>
      <div style={styles.card}>
        <div style={styles.header}>
          <div style={styles.brand}>
            <div style={styles.logo}>💸</div>
            <div style={styles.title}>Rutuja&apos;s SplitSmart</div>
          </div>
          <button style={styles.signout} onClick={signOut}>
            Sign out
          </button>
        </div>

        <div style={styles.groupBar}>
          <select
            style={styles.select}
            value={groupId}
            onChange={(e) => setGroupId(e.target.value)}
            disabled={loadingGroups}
          >
            {groups.length === 0 && <option value="">No groups yet</option>}
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
          <button style={styles.groupBtn} onClick={createGroup}>
            + New
          </button>
          <button style={styles.groupBtn} onClick={joinGroup}>
            Join
          </button>
        </div>

        {currentGroup && (
          <div style={styles.codeLine}>
            Invite code: <b style={styles.codeBadge}>{currentGroup.join_code}</b>
          </div>
        )}

        {appError && (
          <div style={styles.errorBanner} role="alert">
            <span>{appError}</span>
            <button style={styles.dismissBtn} onClick={() => setAppError('')} aria-label="Dismiss error">
              ×
            </button>
          </div>
        )}

        {loadingGroups || loadingExpenses ? (
          <div style={styles.centerState}>
            <span className="ss-spinner" />
            <span>Loading expenses…</span>
          </div>
        ) : groupId ? (
          <>
            <div style={styles.list}>
              {expenses.length === 0 && (
                <div style={styles.emptyCard}>
                  <div style={styles.emptyIcon}>🧾</div>
                  <div style={styles.emptyTitle}>Nothing split here yet</div>
                  <div style={styles.emptySub}>
                    Type something like <b>&ldquo;Dinner 450&rdquo;</b> in the bar below to add your first expense.
                  </div>
                </div>
              )}
              {expenses.map((e) => (
                <div key={e.id} style={styles.item}>
                  <div style={styles.itemEmoji}>{e.emoji || '🧾'}</div>
                  <div style={styles.itemMain}>
                    <div style={styles.itemName}>{e.name}</div>
                    <div style={styles.itemPaid}>paid by {e.paid_by}</div>
                  </div>
                  <div style={styles.itemAmount}>{inr(e.amount)}</div>
                  <button
                    style={styles.remove}
                    onClick={() => removeExpense(e.id)}
                    aria-label={`Remove ${e.name}`}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
            <div style={styles.total}>Total {inr(total)}</div>
          </>
        ) : (
          <div style={styles.emptyCard}>
            <div style={styles.emptyIcon}>✨</div>
            <div style={styles.emptyTitle}>Welcome to your private space</div>
            <div style={styles.emptySub}>
              Tap <b>+ New</b> above to start a group, or <b>Join</b> with a friend&apos;s invite code.
            </div>
          </div>
        )}
      </div>

      {groupId && (
        <div style={styles.bottomBar}>
          <div style={styles.bottomInner}>
            <input
              style={styles.bottomInput}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && addExpense()}
              placeholder={submitting ? 'AI is adding expense…' : 'Add an expense (e.g. Cab 240)…'}
              disabled={submitting}
            />
            <button
              style={{
                ...styles.bottomAddBtn,
                opacity: submitting || !text.trim() ? 0.65 : 1,
                cursor: submitting ? 'not-allowed' : 'pointer',
              }}
              onClick={addExpense}
              disabled={submitting || !text.trim()}
              aria-label="Add expense"
            >
              {submitting ? <span className="ss-spinner-white" /> : '+'}
            </button>
          </div>
        </div>
      )}
    </main>
  );
}

const ACCENT = '#0F766E';
const ACCENT_DARK = '#115E59';

const globalCss = `
  html, body {
    max-width: 100%;
    overflow-x: hidden;
    background: #F3F4F6;
    margin: 0;
  }
  * {
    box-sizing: border-box;
  }
  @keyframes ss-spin {
    to { transform: rotate(360deg); }
  }
  .ss-spinner {
    width: 18px;
    height: 18px;
    border: 2.5px solid #D1D5DB;
    border-top-color: ${ACCENT};
    border-radius: 50%;
    display: inline-block;
    animation: ss-spin 0.7s linear infinite;
    flex: none;
  }
  .ss-spinner-white {
    width: 20px;
    height: 20px;
    border: 2.5px solid rgba(255, 255, 255, 0.35);
    border-top-color: #FFFFFF;
    border-radius: 50%;
    display: inline-block;
    animation: ss-spin 0.7s linear infinite;
  }
`;

const styles = {
  page: {
    minHeight: '100vh',
    width: '100%',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    padding: '16px 12px 32px',
  },
  pageWithBar: {
    minHeight: '100vh',
    width: '100%',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    padding: '12px 12px 104px',
  },
  card: {
    width: '100%',
    maxWidth: 480,
    background: '#FFFFFF',
    borderRadius: 22,
    boxShadow: '0 12px 32px -16px rgba(17, 24, 39, 0.16)',
    border: '1px solid #E5E7EB',
    padding: 18,
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 16,
  },
  brand: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    minWidth: 0,
  },
  logo: {
    width: 40,
    height: 40,
    borderRadius: 12,
    display: 'grid',
    placeItems: 'center',
    fontSize: 20,
    background: '#CCFBF1',
    border: '1px solid #99F6E4',
    flex: 'none',
  },
  title: {
    fontSize: 18,
    fontWeight: 800,
    color: '#111827',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  subtitle: {
    color: '#4B5563',
    fontSize: 14,
    lineHeight: 1.45,
    marginTop: 0,
    marginBottom: 16,
  },
  signout: {
    minHeight: 44,
    border: '1px solid #E5E7EB',
    background: '#F9FAFB',
    borderRadius: 12,
    padding: '0 14px',
    fontSize: 13.5,
    fontWeight: 700,
    color: '#374151',
    cursor: 'pointer',
    flex: 'none',
  },
  groupBar: {
    display: 'flex',
    gap: 8,
    marginBottom: 10,
  },
  select: {
    flex: 1,
    minWidth: 0,
    minHeight: 46,
    border: '1px solid #D1D5DB',
    borderRadius: 12,
    padding: '0 12px',
    fontSize: 15,
    fontWeight: 700,
    background: '#F9FAFB',
    color: '#111827',
  },
  groupBtn: {
    flex: 'none',
    minHeight: 46,
    minWidth: 64,
    border: `1px solid ${ACCENT}`,
    background: '#FFFFFF',
    borderRadius: 12,
    padding: '0 14px',
    fontSize: 14,
    fontWeight: 800,
    color: ACCENT,
    cursor: 'pointer',
  },
  codeLine: {
    fontSize: 13,
    color: '#4B5563',
    marginBottom: 14,
  },
  codeBadge: {
    color: ACCENT_DARK,
    background: '#F0FDFA',
    border: '1px solid #99F6E4',
    padding: '2px 8px',
    borderRadius: 8,
    letterSpacing: 0.5,
  },
  errorBanner: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    background: '#FEF2F2',
    border: '1px solid #FECACA',
    color: '#991B1B',
    borderRadius: 12,
    padding: '10px 12px',
    fontSize: 13.5,
    marginBottom: 14,
  },
  dismissBtn: {
    minWidth: 32,
    minHeight: 32,
    border: 'none',
    background: 'transparent',
    color: '#991B1B',
    fontSize: 20,
    fontWeight: 700,
    cursor: 'pointer',
    flex: 'none',
  },
  infoBanner: {
    marginTop: 12,
    padding: '10px 12px',
    borderRadius: 12,
    background: '#F0FDFA',
    border: '1px solid #99F6E4',
    fontSize: 13.5,
    color: ACCENT_DARK,
  },
  inputFull: {
    width: '100%',
    minHeight: 48,
    border: '1px solid #D1D5DB',
    borderRadius: 12,
    padding: '12px 14px',
    fontSize: 16,
    outline: 'none',
    background: '#F9FAFB',
    marginBottom: 12,
  },
  authRow: {
    display: 'flex',
    gap: 10,
    marginTop: 4,
  },
  primaryBtn: {
    flex: 1,
    minHeight: 48,
    border: 'none',
    borderRadius: 12,
    padding: '0 16px',
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: 800,
    background: ACCENT,
    cursor: 'pointer',
  },
  secondaryBtn: {
    flex: 1,
    minHeight: 48,
    border: '1px solid #D1D5DB',
    borderRadius: 12,
    padding: '0 16px',
    color: '#111827',
    fontSize: 15,
    fontWeight: 800,
    background: '#FFFFFF',
    cursor: 'pointer',
  },
  centerState: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    padding: '32px 12px',
    color: '#4B5563',
    fontSize: 14.5,
    fontWeight: 600,
  },
  list: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    minHeight: 60,
  },
  emptyCard: {
    textAlign: 'center',
    background: '#F9FAFB',
    border: '1px dashed #D1D5DB',
    borderRadius: 16,
    padding: '28px 16px',
  },
  emptyIcon: {
    fontSize: 28,
    marginBottom: 8,
  },
  emptyTitle: {
    fontSize: 15.5,
    fontWeight: 800,
    color: '#111827',
    marginBottom: 4,
  },
  emptySub: {
    fontSize: 13.5,
    color: '#4B5563',
    lineHeight: 1.45,
  },
  item: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    background: '#F9FAFB',
    border: '1px solid #E5E7EB',
    borderRadius: 16,
    padding: '12px 12px',
  },
  itemEmoji: {
    width: 40,
    height: 40,
    borderRadius: 12,
    display: 'grid',
    placeItems: 'center',
    background: '#FFFFFF',
    border: '1px solid #E5E7EB',
    fontSize: 19,
    flex: 'none',
  },
  itemMain: {
    flex: 1,
    minWidth: 0,
  },
  itemName: {
    fontWeight: 700,
    fontSize: 15,
    color: '#111827',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  itemPaid: {
    color: '#6B7280',
    fontSize: 12.5,
    marginTop: 2,
  },
  itemAmount: {
    fontWeight: 800,
    fontSize: 15.5,
    color: ACCENT_DARK,
    flex: 'none',
  },
  remove: {
    flex: 'none',
    width: 44,
    height: 44,
    borderRadius: 12,
    border: 'none',
    background: 'transparent',
    color: '#6B7280',
    fontSize: 22,
    cursor: 'pointer',
    display: 'grid',
    placeItems: 'center',
  },
  total: {
    textAlign: 'center',
    marginTop: 18,
    paddingTop: 16,
    borderTop: '1px solid #E5E7EB',
    fontWeight: 800,
    fontSize: 17,
    color: '#111827',
  },
  bottomBar: {
    position: 'fixed',
    left: 0,
    right: 0,
    bottom: 0,
    background: 'rgba(255, 255, 255, 0.96)',
    borderTop: '1px solid #E5E7EB',
    padding: '10px 12px calc(10px + env(safe-area-inset-bottom, 0px))',
    display: 'flex',
    justifyContent: 'center',
    zIndex: 50,
  },
  bottomInner: {
    width: '100%',
    maxWidth: 480,
    display: 'flex',
    gap: 10,
  },
  bottomInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    border: '1px solid #D1D5DB',
    borderRadius: 14,
    padding: '0 14px',
    fontSize: 16,
    outline: 'none',
    background: '#F9FAFB',
    color: '#111827',
  },
  bottomAddBtn: {
    flex: 'none',
    width: 52,
    minHeight: 48,
    borderRadius: 14,
    border: 'none',
    color: '#FFFFFF',
    fontSize: 26,
    fontWeight: 700,
    background: ACCENT,
    display: 'grid',
    placeItems: 'center',
  },
};