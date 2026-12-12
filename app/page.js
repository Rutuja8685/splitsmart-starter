'use client';

import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabaseClient';

const CATEGORIES = [
  { id: 'Food', label: 'Food & Dining', emoji: '🍽️' },
  { id: 'Travel', label: 'Travel & Cab', emoji: '🚕' },
  { id: 'Entertainment', label: 'Entertainment', emoji: '🎬' },
  { id: 'Stationery', label: 'Stationery', emoji: '📚' },
  { id: 'Rent & Bills', label: 'Rent & Bills', emoji: '🏠' },
  { id: 'Other', label: 'Other', emoji: '🧾' },
];

const getCat = (id) => CATEGORIES.find((c) => c.id === id) || CATEGORIES[CATEGORIES.length - 1];
const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });

const formatDateTime = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export default function Home() {
  // Auth & Profile state
  const [session, setSession] = useState(null);
  const [checking, setChecking] = useState(true);
  const [profile, setProfile] = useState(null);
  const [authMode, setAuthMode] = useState('signin'); // 'signin' | 'signup'
  const [fullName, setFullName] = useState('');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  // Toast feedback state (responsive success/error banner)
  const [toast, setToast] = useState(null); // { type: 'success' | 'error', text: string }

  // Group & Member state
  const [groups, setGroups] = useState([]);
  const [groupId, setGroupId] = useState('');
  const [members, setMembers] = useState([]);
  const [loadingGroups, setLoadingGroups] = useState(false);
  const [pendingJoinCode, setPendingJoinCode] = useState('');

  // Expense state
  const [expenses, setExpenses] = useState([]);
  const [loadingExpenses, setLoadingExpenses] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Add Expense Form state
  const [titleInput, setTitleInput] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [categoryInput, setCategoryInput] = useState('Food');
  const [selectedMembers, setSelectedMembers] = useState([]);
  const [showSplitPicker, setShowSplitPicker] = useState(false);

  // Filter & Edit state
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [editingId, setEditingId] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editCategory, setEditCategory] = useState('Other');
  const [editSplitMembers, setEditSplitMembers] = useState([]);
  const [savingEdit, setSavingEdit] = useState(false);

  const notify = (type, text) => {
    setToast({ type, text });
  };

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  // Capture ?join=CODE referral parameter from URL
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const code = params.get('join');
    if (code) {
      setPendingJoinCode(code.trim().toUpperCase());
      setAuthMode('signup');
    }
  }, []);

  // Auth listener
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setChecking(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  // Load current user's profile
  useEffect(() => {
    if (!session?.user?.id) {
      setProfile(null);
      return;
    }
    supabase
      .from('profiles')
      .select('*')
      .eq('id', session.user.id)
      .single()
      .then(({ data }) => {
        if (data) setProfile(data);
      });
  }, [session]);

  const loadGroups = async () => {
    setLoadingGroups(true);
    const { data, error } = await supabase.from('groups').select('*').order('created_at');
    setLoadingGroups(false);
    if (error) {
      notify('error', 'Failed to load groups: ' + error.message);
      return [];
    }
    setGroups(data || []);
    if (data && data.length) {
      setGroupId((cur) => (data.find((g) => g.id === cur) ? cur : data[0].id));
    }
    return data || [];
  };

  // Auto-join if user arrived via shareable invite link
  useEffect(() => {
    if (!session) {
      setGroups([]);
      setGroupId('');
      setMembers([]);
      return;
    }

    const init = async () => {
      if (pendingJoinCode) {
        const codeToJoin = pendingJoinCode;
        setPendingJoinCode('');
        const { data: joinedGid, error } = await supabase.rpc('join_group', { code: codeToJoin });
        if (typeof window !== 'undefined') {
          window.history.replaceState({}, '', window.location.pathname);
        }
        if (error) {
          notify('error', `Invite link error (${codeToJoin}): ${error.message}`);
          await loadGroups();
        } else {
          notify('success', `Joined group using invite code ${codeToJoin}!`);
          await loadGroups();
          setGroupId(joinedGid);
        }
      } else {
        await loadGroups();
      }
    };

    init();
  }, [session]);

  // Load members and expenses whenever active group changes
  useEffect(() => {
    if (!session || !groupId) {
      setExpenses([]);
      setMembers([]);
      return;
    }

    setLoadingExpenses(true);
    setEditingId(null);

    Promise.all([
      supabase.rpc('get_group_members', { gid: groupId }),
      supabase.from('expenses').select('*').eq('group_id', groupId).order('created_at', { ascending: false }),
    ]).then(([membersRes, expRes]) => {
      setLoadingExpenses(false);
      if (membersRes.error) {
        notify('error', 'Could not load members: ' + membersRes.error.message);
      } else {
        const list = membersRes.data || [];
        setMembers(list);
        setSelectedMembers(list.map((m) => m.user_id)); // default: split equally among all members
      }

      if (expRes.error) {
        notify('error', 'Could not load expenses: ' + expRes.error.message);
      } else {
        setExpenses(expRes.data || []);
      }
    });
  }, [session, groupId]);

  // Sign Up with Full Name + Mobile validation
  const handleSignUp = async (e) => {
    e.preventDefault();
    const cleanName = fullName.trim();
    const cleanMobile = mobile.replace(/\s+/g, '');
    const cleanEmail = email.trim();

    if (cleanName.length < 2) {
      notify('error', 'Please enter your full name (at least 2 characters).');
      return;
    }
    if (!/^[6-9]\d{9}$/.test(cleanMobile)) {
      notify('error', 'Please enter a valid 10-digit Indian mobile number.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      notify('error', 'Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      notify('error', 'Password must be at least 6 characters long.');
      return;
    }

    setAuthLoading(true);
    const { data, error } = await supabase.auth.signUp({
      email: cleanEmail,
      password,
      options: {
        data: {
          full_name: cleanName,
          mobile: cleanMobile,
        },
      },
    });
    setAuthLoading(false);

    if (error) {
      notify('error', error.message);
      return;
    }

    if (data?.user) {
      await supabase.from('profiles').upsert({
        id: data.user.id,
        full_name: cleanName,
        mobile: cleanMobile,
        email: cleanEmail,
      });
    }

    notify('success', `Welcome, ${cleanName}! Your account is ready.`);
  };

  const handleSignIn = async (e) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      notify('error', 'Enter both your email and password.');
      return;
    }
    setAuthLoading(true);
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setAuthLoading(false);
    if (error) {
      notify('error', error.message);
    } else {
      notify('success', 'Signed in successfully.');
    }
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    notify('success', 'Signed out.');
  };

  const createGroup = async () => {
    const name = prompt('Enter a name for your new group (e.g. Goa Trip, Flat 304):');
    if (!name || !name.trim()) return;
    const { data: g, error } = await supabase
      .from('groups')
      .insert({ name: name.trim(), created_by: session.user.id })
      .select()
      .single();
    if (error) {
      notify('error', 'Could not create group: ' + error.message);
      return;
    }
    const { error: mErr } = await supabase
      .from('group_members')
      .insert({ group_id: g.id, user_id: session.user.id });
    if (mErr) {
      notify('error', 'Could not join group: ' + mErr.message);
      return;
    }
    await loadGroups();
    setGroupId(g.id);
    notify('success', `Group "${g.name}" created!`);
  };

  const joinGroup = async () => {
    const code = prompt('Enter the 6-character group invite code:');
    if (!code || !code.trim()) return;
    const { data, error } = await supabase.rpc('join_group', { code: code.trim() });
    if (error) {
      notify('error', 'Could not join group: ' + error.message);
      return;
    }
    await loadGroups();
    setGroupId(data);
    notify('success', 'Joined group successfully!');
  };

  const currentGroup = groups.find((g) => g.id === groupId);

  // Shareable Invitation Link + Referral Message
  const shareInviteLink = async () => {
    if (!currentGroup) return;
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://splitsmart-starter-psi.vercel.app';
    const inviteUrl = `${origin}/?join=${currentGroup.join_code}`;
    const senderName = profile?.full_name || 'Your friend';
    const referralMessage = `Hey! ${senderName} invited you to join "${currentGroup.name}" on Rutuja's SplitSmart to track & split group expenses effortlessly.\n\n👉 Join directly: ${inviteUrl}\n🔑 Or use invite code: ${currentGroup.join_code}`;

    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({
          title: `Join ${currentGroup.name} on SplitSmart`,
          text: referralMessage,
          url: inviteUrl,
        });
        notify('success', 'Invite link shared!');
      } else {
        await navigator.clipboard.writeText(referralMessage);
        notify('success', 'Referral message & invite link copied to clipboard!');
      }
    } catch {
      try {
        await navigator.clipboard.writeText(referralMessage);
        notify('success', 'Referral message & invite link copied!');
      } catch {
        notify('error', `Share this code manually: ${currentGroup.join_code}`);
      }
    }
  };

  // Validate & Add Expense (Amount strictly mandatory)
  const addExpense = async (e) => {
    e.preventDefault();
    if (!groupId || submitting) return;

    const cleanTitle = titleInput.trim();
    const rawAmount = amountInput.trim();
    const numericAmount = Number(rawAmount);

    if (!cleanTitle) {
      notify('error', 'Please enter an expense title (e.g. Dinner, Cab, Notebooks).');
      return;
    }
    if (!rawAmount || Number.isNaN(numericAmount) || numericAmount <= 0) {
      notify('error', 'Expense amount is mandatory and must be greater than ₹0.');
      return;
    }
    if (numericAmount > 10000000) {
      notify('error', 'Please enter a realistic expense amount.');
      return;
    }
    if (selectedMembers.length === 0) {
      notify('error', 'Select at least one group member to split this expense with.');
      return;
    }

    setSubmitting(true);
    const creatorName = profile?.full_name || session.user.email.split('@')[0];
    const catObj = getCat(categoryInput);

    const { data: rows, error } = await supabase
      .from('expenses')
      .insert({
        user_id: session.user.id,
        group_id: groupId,
        name: cleanTitle,
        amount: numericAmount,
        category: catObj.id,
        emoji: catObj.emoji,
        paid_by: creatorName,
        added_by_name: creatorName,
        split_between: selectedMembers,
      })
      .select();

    setSubmitting(false);

    if (error) {
      notify('error', 'Could not save expense: ' + error.message);
      return;
    }

    setExpenses((prev) => [rows[0], ...prev]);
    setTitleInput('');
    setAmountInput('');
    notify('success', `Added "${cleanTitle}" (${inr(numericAmount)})`);
  };

  // Start Editing Own Expense
  const startEdit = (exp) => {
    if (exp.user_id !== session.user.id) {
      notify('error', 'Only the person who added this expense can edit it.');
      return;
    }
    setEditingId(exp.id);
    setEditTitle(exp.name);
    setEditAmount(String(exp.amount));
    setEditCategory(exp.category || 'Other');
    setEditSplitMembers(
      exp.split_between && exp.split_between.length > 0
        ? exp.split_between
        : members.map((m) => m.user_id)
    );
  };

  // Save Edited Expense
  const saveEdit = async (id) => {
    const cleanTitle = editTitle.trim();
    const numericAmount = Number(editAmount);

    if (!cleanTitle) {
      notify('error', 'Expense title cannot be empty.');
      return;
    }
    if (!editAmount || Number.isNaN(numericAmount) || numericAmount <= 0) {
      notify('error', 'Amount must be greater than ₹0.');
      return;
    }
    if (editSplitMembers.length === 0) {
      notify('error', 'Select at least one member to split with.');
      return;
    }

    setSavingEdit(true);
    const catObj = getCat(editCategory);
    const { data: updated, error } = await supabase
      .from('expenses')
      .update({
        name: cleanTitle,
        amount: numericAmount,
        category: catObj.id,
        emoji: catObj.emoji,
        split_between: editSplitMembers,
      })
      .eq('id', id)
      .eq('user_id', session.user.id)
      .select()
      .single();

    setSavingEdit(false);

    if (error) {
      notify('error', 'Update failed: ' + error.message);
      return;
    }

    setExpenses((list) => list.map((item) => (item.id === id ? updated : item)));
    setEditingId(null);
    notify('success', 'Expense updated.');
  };

  // Delete Own Expense
  const removeExpense = async (exp) => {
    if (exp.user_id !== session.user.id) {
      notify('error', 'Only the person who added this expense can delete it.');
      return;
    }
    const { error } = await supabase
      .from('expenses')
      .delete()
      .eq('id', exp.id)
      .eq('user_id', session.user.id);

    if (error) {
      notify('error', 'Could not delete expense: ' + error.message);
      return;
    }
    setExpenses((list) => list.filter((e) => e.id !== exp.id));
    notify('success', 'Expense deleted.');
  };

  const toggleMember = (uid, list, setter) => {
    if (list.includes(uid)) {
      setter(list.filter((id) => id !== uid));
    } else {
      setter([...list, uid]);
    }
  };

  // Filtered expenses & category breakdown
  const filteredExpenses = useMemo(() => {
    if (categoryFilter === 'ALL') return expenses;
    return expenses.filter((e) => (e.category || 'Other') === categoryFilter);
  }, [expenses, categoryFilter]);

  const categoryTotals = useMemo(() => {
    const map = {};
    for (const c of CATEGORIES) map[c.id] = 0;
    for (const e of expenses) {
      const key = map[e.category] !== undefined ? e.category : 'Other';
      map[key] += Number(e.amount || 0);
    }
    return map;
  }, [expenses]);

  const totalOverall = useMemo(
    () => expenses.reduce((sum, e) => sum + Number(e.amount || 0), 0),
    [expenses]
  );

  const filteredTotal = useMemo(
    () => filteredExpenses.reduce((sum, e) => sum + Number(e.amount || 0), 0),
    [filteredExpenses]
  );

  // Equal Split Settlement Calculation ("Who Owes Whom")
  const settlements = useMemo(() => {
    if (members.length === 0 || expenses.length === 0) return [];
    const nameMap = {};
    const balances = {};
    members.forEach((m) => {
      nameMap[m.user_id] = m.full_name;
      balances[m.user_id] = 0;
    });

    expenses.forEach((exp) => {
      const amt = Number(exp.amount || 0);
      const payer = exp.user_id;
      const participants =
        exp.split_between && exp.split_between.length > 0
          ? exp.split_between.filter((id) => balances[id] !== undefined)
          : members.map((m) => m.user_id);

      if (participants.length === 0) return;
      const share = amt / participants.length;

      if (balances[payer] !== undefined) {
        balances[payer] += amt;
      }
      participants.forEach((uid) => {
        balances[uid] -= share;
      });
    });

    const debtors = [];
    const creditors = [];
    Object.entries(balances).forEach(([uid, bal]) => {
      if (bal < -0.01) debtors.push({ uid, amount: -bal });
      else if (bal > 0.01) creditors.push({ uid, amount: bal });
    });

    debtors.sort((a, b) => b.amount - a.amount);
    creditors.sort((a, b) => b.amount - a.amount);

    const txns = [];
    let i = 0;
    let j = 0;
    while (i < debtors.length && j < creditors.length) {
      const pay = Math.min(debtors[i].amount, creditors[j].amount);
      txns.push({
        from: nameMap[debtors[i].uid] || 'Member',
        to: nameMap[creditors[j].uid] || 'Member',
        amount: pay,
      });
      debtors[i].amount -= pay;
      creditors[j].amount -= pay;
      if (debtors[i].amount < 0.01) i++;
      if (creditors[j].amount < 0.01) j++;
    }
    return txns;
  }, [members, expenses]);

  const memberNameById = (uid) => members.find((m) => m.user_id === uid)?.full_name || 'Member';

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

  // AUTH SCREEN (Sign In & Sign Up with Full Name + Mobile Number)
  if (!session) {
    return (
      <main style={styles.page}>
        <style>{globalCss}</style>
        {toast && (
          <div style={toast.type === 'error' ? styles.toastError : styles.toastSuccess} role="alert">
            <span>{toast.text}</span>
            <button style={styles.toastClose} onClick={() => setToast(null)}>×</button>
          </div>
        )}

        <div style={styles.card}>
          <div style={styles.header}>
            <div style={styles.brand}>
              <div style={styles.logo}>💸</div>
              <div>
                <div style={styles.title}>Rutuja&apos;s SplitSmart</div>
                <div style={styles.tagline}>Smart group expense splitting</div>
              </div>
            </div>
          </div>

          {pendingJoinCode && (
            <div style={styles.inviteCallout}>
              🎟️ You&apos;ve been invited to join group <b>{pendingJoinCode}</b>. Sign in or create an account below to join automatically!
            </div>
          )}

          <div style={styles.tabRow}>
            <button
              type="button"
              style={authMode === 'signin' ? styles.tabActive : styles.tabInactive}
              onClick={() => setAuthMode('signin')}
            >
              Sign In
            </button>
            <button
              type="button"
              style={authMode === 'signup' ? styles.tabActive : styles.tabInactive}
              onClick={() => setAuthMode('signup')}
            >
              Create Account
            </button>
          </div>

          {authMode === 'signup' ? (
            <form onSubmit={handleSignUp}>
              <label style={styles.label}>Full Name *</label>
              <input
                style={styles.inputFull}
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Rutuja Karande"
                required
              />

              <label style={styles.label}>Mobile Number (10 digits) *</label>
              <input
                style={styles.inputFull}
                type="tel"
                inputMode="numeric"
                maxLength={10}
                value={mobile}
                onChange={(e) => setMobile(e.target.value.replace(/\D/g, ''))}
                placeholder="e.g. 9876543210"
                required
              />

              <label style={styles.label}>Email Address *</label>
              <input
                style={styles.inputFull}
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                required
              />

              <label style={styles.label}>Password (min 6 characters) *</label>
              <input
                style={styles.inputFull}
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                required
              />

              <button style={styles.primaryBtnFull} type="submit" disabled={authLoading}>
                {authLoading ? 'Creating account…' : 'Create Account'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleSignIn}>
              <label style={styles.label}>Email Address</label>
              <input
                style={styles.inputFull}
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                required
              />

              <label style={styles.label}>Password</label>
              <input
                style={styles.inputFull}
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                required
              />

              <button style={styles.primaryBtnFull} type="submit" disabled={authLoading}>
                {authLoading ? 'Signing in…' : 'Sign In'}
              </button>
            </form>
          )}
        </div>
      </main>
    );
  }

  // MAIN DASHBOARD
  return (
    <main style={styles.pageWithBar}>
      <style>{globalCss}</style>

      {toast && (
        <div style={toast.type === 'error' ? styles.toastError : styles.toastSuccess} role="alert">
          <span>{toast.text}</span>
          <button style={styles.toastClose} onClick={() => setToast(null)}>×</button>
        </div>
      )}

      <div style={styles.card}>
        {/* Header */}
        <div style={styles.header}>
          <div style={styles.brand}>
            <div style={styles.logo}>💸</div>
            <div>
              <div style={styles.title}>Rutuja&apos;s SplitSmart</div>
              <div style={styles.tagline}>
                Hi, {profile?.full_name || session.user.email.split('@')[0]}
              </div>
            </div>
          </div>
          <button style={styles.signout} onClick={signOut}>
            Sign out
          </button>
        </div>

        {/* Group Selector & Actions */}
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

        {/* Group Invite Code + Shareable Referral Link */}
        {currentGroup && (
          <div style={styles.inviteBox}>
            <div>
              <span style={styles.inviteLabel}>Invite Code: </span>
              <b style={styles.codeBadge}>{currentGroup.join_code}</b>
            </div>
            <button style={styles.shareBtn} onClick={shareInviteLink}>
              🔗 Share Link
            </button>
          </div>
        )}

        {/* Group Members Strip */}
        {groupId && members.length > 0 && (
          <div style={styles.sectionBox}>
            <div style={styles.sectionHeader}>
              <span>Group Members ({members.length})</span>
            </div>
            <div style={styles.memberChips}>
              {members.map((m) => (
                <span key={m.user_id} style={styles.memberChip}>
                  👤 {m.full_name}
                  {m.user_id === session.user.id ? ' (You)' : ''}
                </span>
              ))}
            </div>
          </div>
        )}

        {loadingGroups || loadingExpenses ? (
          <div style={styles.centerState}>
            <span className="ss-spinner" />
            <span>Loading group data…</span>
          </div>
        ) : groupId ? (
          <>
            {/* Category Filter & Summary */}
            <div style={styles.sectionBox}>
              <div style={styles.sectionHeader}>
                <span>Filter by Category</span>
                <span style={styles.summaryPill}>
                  {categoryFilter === 'ALL'
                    ? `All: ${inr(totalOverall)}`
                    : `${categoryFilter}: ${inr(filteredTotal)}`}
                </span>
              </div>
              <div style={styles.filterScroll}>
                <button
                  style={categoryFilter === 'ALL' ? styles.filterChipActive : styles.filterChip}
                  onClick={() => setCategoryFilter('ALL')}
                >
                  All ({inr(totalOverall)})
                </button>
                {CATEGORIES.map((c) => (
                  <button
                    key={c.id}
                    style={categoryFilter === c.id ? styles.filterChipActive : styles.filterChip}
                    onClick={() => setCategoryFilter(c.id)}
                  >
                    {c.emoji} {c.id} ({inr(categoryTotals[c.id])})
                  </button>
                ))}
              </div>
            </div>

            {/* Expense List */}
            <div style={styles.list}>
              {filteredExpenses.length === 0 && (
                <div style={styles.emptyCard}>
                  <div style={styles.emptyIcon}>🧾</div>
                  <div style={styles.emptyTitle}>
                    {categoryFilter === 'ALL' ? 'No expenses yet' : `No ${categoryFilter} expenses`}
                  </div>
                  <div style={styles.emptySub}>
                    Use the bar at the bottom to add a title, mandatory amount, category, and split members.
                  </div>
                </div>
              )}

              {filteredExpenses.map((e) => {
                const isOwner = e.user_id === session.user.id;
                const catObj = getCat(e.category);
                const splitList =
                  e.split_between && e.split_between.length > 0
                    ? e.split_between
                    : members.map((m) => m.user_id);
                const perHead = splitList.length > 0 ? Number(e.amount) / splitList.length : Number(e.amount);

                if (editingId === e.id) {
                  return (
                    <div key={e.id} style={styles.editCard}>
                      <div style={styles.editHeader}>Edit Expense</div>
                      <input
                        style={styles.editInput}
                        value={editTitle}
                        onChange={(ev) => setEditTitle(ev.target.value)}
                        placeholder="Expense title"
                      />
                      <div style={styles.editRow}>
                        <input
                          style={styles.editInput}
                          type="number"
                          min="1"
                          step="any"
                          value={editAmount}
                          onChange={(ev) => setEditAmount(ev.target.value)}
                          placeholder="Amount (₹)"
                        />
                        <select
                          style={styles.editInput}
                          value={editCategory}
                          onChange={(ev) => setEditCategory(ev.target.value)}
                        >
                          {CATEGORIES.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.emoji} {c.id}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div style={styles.splitLabel}>Split equally among:</div>
                      <div style={styles.splitChecks}>
                        {members.map((m) => (
                          <label key={m.user_id} style={styles.checkPill}>
                            <input
                              type="checkbox"
                              checked={editSplitMembers.includes(m.user_id)}
                              onChange={() => toggleMember(m.user_id, editSplitMembers, setEditSplitMembers)}
                            />
                            <span>{m.full_name}</span>
                          </label>
                        ))}
                      </div>
                      <div style={styles.editActions}>
                        <button
                          style={styles.saveBtn}
                          onClick={() => saveEdit(e.id)}
                          disabled={savingEdit}
                        >
                          {savingEdit ? 'Saving…' : 'Save Changes'}
                        </button>
                        <button style={styles.cancelBtn} onClick={() => setEditingId(null)}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  );
                }

                return (
                  <div key={e.id} style={styles.item}>
                    <div style={styles.itemEmoji}>{catObj.emoji}</div>
                    <div style={styles.itemMain}>
                      <div style={styles.itemTopRow}>
                        <span style={styles.itemName}>{e.name}</span>
                        <span style={styles.catBadge}>{catObj.id}</span>
                      </div>
                      <div style={styles.itemMeta}>
                        Added by <b>{e.added_by_name || e.paid_by}</b> • {formatDateTime(e.created_at)}
                      </div>
                      <div style={styles.itemSplit}>
                        Split ({splitList.length}): {splitList.map(memberNameById).join(', ')} ({inr(perHead)}/person)
                      </div>
                    </div>
                    <div style={styles.itemRight}>
                      <div style={styles.itemAmount}>{inr(e.amount)}</div>
                      {isOwner && (
                        <div style={styles.ownerActions}>
                          <button
                            style={styles.iconAction}
                            onClick={() => startEdit(e)}
                            title="Edit expense"
                            aria-label="Edit expense"
                          >
                            ✏️
                          </button>
                          <button
                            style={styles.iconAction}
                            onClick={() => removeExpense(e)}
                            title="Delete expense"
                            aria-label="Delete expense"
                          >
                            🗑️
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Equal Split Settlement Summary */}
            {settlements.length > 0 && (
              <div style={styles.settlementCard}>
                <div style={styles.settlementTitle}>⚖️ Equal Split Settlement</div>
                {settlements.map((s, idx) => (
                  <div key={idx} style={styles.settlementRow}>
                    <span>
                      <b>{s.from}</b> pays <b>{s.to}</b>
                    </span>
                    <span style={styles.settlementAmt}>{inr(s.amount)}</span>
                  </div>
                ))}
              </div>
            )}

            <div style={styles.totalBar}>
              <span>Group Total</span>
              <span>{inr(totalOverall)}</span>
            </div>
          </>
        ) : (
          <div style={styles.emptyCard}>
            <div style={styles.emptyIcon}>✨</div>
            <div style={styles.emptyTitle}>Create or join a group</div>
            <div style={styles.emptySub}>
              Tap <b>+ New</b> above to create an expense group, or <b>Join</b> using a 6-character code.
            </div>
          </div>
        )}
      </div>

      {/* Pinned Bottom Expense Entry Bar */}
      {groupId && (
        <form style={styles.bottomBar} onSubmit={addExpense}>
          <div style={styles.bottomInner}>
            {showSplitPicker && members.length > 0 && (
              <div style={styles.splitDrawer}>
                <div style={styles.splitDrawerTitle}>Split equally between:</div>
                <div style={styles.splitChecks}>
                  {members.map((m) => (
                    <label key={m.user_id} style={styles.checkPill}>
                      <input
                        type="checkbox"
                        checked={selectedMembers.includes(m.user_id)}
                        onChange={() => toggleMember(m.user_id, selectedMembers, setSelectedMembers)}
                      />
                      <span>{m.full_name}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div style={styles.bottomRow1}>
              <input
                style={styles.bottomTitleInput}
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                placeholder="Title (e.g. Lunch, Cab) *"
                disabled={submitting}
              />
              <input
                style={styles.bottomAmtInput}
                type="number"
                inputMode="decimal"
                min="1"
                step="any"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="₹ Amount *"
                disabled={submitting}
              />
            </div>

            <div style={styles.bottomRow2}>
              <select
                style={styles.bottomCatSelect}
                value={categoryInput}
                onChange={(e) => setCategoryInput(e.target.value)}
                disabled={submitting}
              >
                {CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.emoji} {c.id}
                  </option>
                ))}
              </select>

              <button
                type="button"
                style={styles.splitToggleBtn}
                onClick={() => setShowSplitPicker((v) => !v)}
              >
                👥 Split ({selectedMembers.length}/{members.length})
              </button>

              <button
                type="submit"
                style={{
                  ...styles.bottomAddBtn,
                  opacity: submitting ? 0.65 : 1,
                }}
                disabled={submitting}
              >
                {submitting ? <span className="ss-spinner-white" /> : '+ Add'}
              </button>
            </div>
          </div>
        </form>
      )}
    </main>
  );
}

const ACCENT = '#059669'; // Fintech Emerald
const ACCENT_DARK = '#047857';

const globalCss = `
  html, body {
    max-width: 100%;
    overflow-x: hidden;
    background: #F1F5F9;
    color: #0F172A;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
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
    border: 2.5px solid #CBD5E1;
    border-top-color: ${ACCENT};
    border-radius: 50%;
    display: inline-block;
    animation: ss-spin 0.7s linear infinite;
    flex: none;
  }
  .ss-spinner-white {
    width: 18px;
    height: 18px;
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
    padding: '20px 12px 40px',
  },
  pageWithBar: {
    minHeight: '100vh',
    width: '100%',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    padding: '12px 12px 175px',
  },
  card: {
    width: '100%',
    maxWidth: 520,
    background: '#FFFFFF',
    borderRadius: 20,
    boxShadow: '0 10px 30px -12px rgba(15, 23, 42, 0.12)',
    border: '1px solid #E2E8F0',
    padding: 18,
  },
  toastSuccess: {
    position: 'fixed',
    top: 14,
    left: '50%',
    transform: 'translateX(-50%)',
    width: 'calc(100% - 24px)',
    maxWidth: 500,
    zIndex: 100,
    background: '#065F46',
    color: '#FFFFFF',
    padding: '12px 14px',
    borderRadius: 12,
    fontSize: 13.5,
    fontWeight: 600,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    boxShadow: '0 10px 25px rgba(6, 95, 70, 0.25)',
  },
  toastError: {
    position: 'fixed',
    top: 14,
    left: '50%',
    transform: 'translateX(-50%)',
    width: 'calc(100% - 24px)',
    maxWidth: 500,
    zIndex: 100,
    background: '#B91C1C',
    color: '#FFFFFF',
    padding: '12px 14px',
    borderRadius: 12,
    fontSize: 13.5,
    fontWeight: 600,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    boxShadow: '0 10px 25px rgba(185, 28, 28, 0.25)',
  },
  toastClose: {
    background: 'transparent',
    border: 'none',
    color: '#FFFFFF',
    fontSize: 20,
    cursor: 'pointer',
    padding: '0 4px',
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
    width: 42,
    height: 42,
    borderRadius: 12,
    display: 'grid',
    placeItems: 'center',
    fontSize: 21,
    background: '#ECFDF5',
    border: '1px solid #A7F3D0',
    flex: 'none',
  },
  title: {
    fontSize: 18,
    fontWeight: 800,
    color: '#0F172A',
    letterSpacing: '-0.01em',
  },
  tagline: {
    fontSize: 12.5,
    color: '#64748B',
    fontWeight: 500,
  },
  inviteCallout: {
    background: '#ECFDF5',
    border: '1px solid #A7F3D0',
    color: '#065F46',
    borderRadius: 12,
    padding: '10px 12px',
    fontSize: 13,
    marginBottom: 14,
    lineHeight: 1.4,
  },
  tabRow: {
    display: 'flex',
    background: '#F1F5F9',
    borderRadius: 12,
    padding: 4,
    marginBottom: 16,
    gap: 4,
  },
  tabActive: {
    flex: 1,
    minHeight: 40,
    borderRadius: 9,
    border: 'none',
    background: '#FFFFFF',
    color: '#0F172A',
    fontWeight: 700,
    fontSize: 14,
    boxShadow: '0 1px 3px rgba(0,0,0,0.08)',
    cursor: 'pointer',
  },
  tabInactive: {
    flex: 1,
    minHeight: 40,
    borderRadius: 9,
    border: 'none',
    background: 'transparent',
    color: '#64748B',
    fontWeight: 600,
    fontSize: 14,
    cursor: 'pointer',
  },
  label: {
    display: 'block',
    fontSize: 12.5,
    fontWeight: 700,
    color: '#334155',
    marginBottom: 5,
  },
  inputFull: {
    width: '100%',
    minHeight: 46,
    border: '1px solid #CBD5E1',
    borderRadius: 12,
    padding: '10px 13px',
    fontSize: 15,
    outline: 'none',
    background: '#F8FAFC',
    marginBottom: 12,
    color: '#0F172A',
  },
  primaryBtnFull: {
    width: '100%',
    minHeight: 48,
    border: 'none',
    borderRadius: 12,
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: 700,
    background: ACCENT,
    cursor: 'pointer',
    marginTop: 4,
  },
  signout: {
    minHeight: 40,
    border: '1px solid #E2E8F0',
    background: '#F8FAFC',
    borderRadius: 10,
    padding: '0 12px',
    fontSize: 13,
    fontWeight: 700,
    color: '#475569',
    cursor: 'pointer',
  },
  groupBar: {
    display: 'flex',
    gap: 8,
    marginBottom: 10,
  },
  select: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    border: '1px solid #CBD5E1',
    borderRadius: 12,
    padding: '0 12px',
    fontSize: 14.5,
    fontWeight: 700,
    background: '#F8FAFC',
    color: '#0F172A',
  },
  groupBtn: {
    flex: 'none',
    minHeight: 44,
    border: `1px solid ${ACCENT}`,
    background: '#FFFFFF',
    borderRadius: 12,
    padding: '0 13px',
    fontSize: 13.5,
    fontWeight: 700,
    color: ACCENT,
    cursor: 'pointer',
  },
  inviteBox: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    background: '#F8FAFC',
    border: '1px solid #E2E8F0',
    borderRadius: 12,
    padding: '8px 12px',
    marginBottom: 12,
  },
  inviteLabel: {
    fontSize: 12.5,
    color: '#64748B',
    fontWeight: 600,
  },
  codeBadge: {
    color: ACCENT_DARK,
    background: '#ECFDF5',
    border: '1px solid #A7F3D0',
    padding: '2px 8px',
    borderRadius: 6,
    fontSize: 13,
    letterSpacing: 0.6,
  },
  shareBtn: {
    minHeight: 36,
    border: 'none',
    background: ACCENT,
    color: '#FFFFFF',
    borderRadius: 9,
    padding: '0 12px',
    fontSize: 12.5,
    fontWeight: 700,
    cursor: 'pointer',
  },
  sectionBox: {
    background: '#F8FAFC',
    border: '1px solid #E2E8F0',
    borderRadius: 14,
    padding: '10px 12px',
    marginBottom: 12,
  },
  sectionHeader: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    fontSize: 12,
    fontWeight: 700,
    color: '#475569',
    textTransform: 'uppercase',
    letterSpacing: '0.03em',
    marginBottom: 8,
  },
  summaryPill: {
    background: '#ECFDF5',
    color: ACCENT_DARK,
    padding: '2px 8px',
    borderRadius: 99,
    fontSize: 11.5,
    textTransform: 'none',
  },
  memberChips: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 6,
  },
  memberChip: {
    background: '#FFFFFF',
    border: '1px solid #CBD5E1',
    borderRadius: 99,
    padding: '4px 10px',
    fontSize: 12.5,
    fontWeight: 600,
    color: '#1E293B',
  },
  filterScroll: {
    display: 'flex',
    gap: 6,
    overflowX: 'auto',
    paddingBottom: 4,
  },
  filterChip: {
    flex: 'none',
    minHeight: 34,
    border: '1px solid #CBD5E1',
    background: '#FFFFFF',
    color: '#334155',
    borderRadius: 99,
    padding: '0 11px',
    fontSize: 12.5,
    fontWeight: 600,
    cursor: 'pointer',
  },
  filterChipActive: {
    flex: 'none',
    minHeight: 34,
    border: `1px solid ${ACCENT}`,
    background: ACCENT,
    color: '#FFFFFF',
    borderRadius: 99,
    padding: '0 11px',
    fontSize: 12.5,
    fontWeight: 700,
    cursor: 'pointer',
  },
  centerState: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    padding: '32px 12px',
    color: '#475569',
    fontSize: 14,
    fontWeight: 600,
  },
  list: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
  },
  emptyCard: {
    textAlign: 'center',
    background: '#F8FAFC',
    border: '1px dashed #CBD5E1',
    borderRadius: 16,
    padding: '26px 16px',
  },
  emptyIcon: {
    fontSize: 28,
    marginBottom: 6,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: 800,
    color: '#0F172A',
    marginBottom: 4,
  },
  emptySub: {
    fontSize: 13,
    color: '#64748B',
    lineHeight: 1.45,
  },
  item: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: 10,
    background: '#FFFFFF',
    border: '1px solid #E2E8F0',
    borderRadius: 14,
    padding: 12,
  },
  itemEmoji: {
    width: 38,
    height: 38,
    borderRadius: 10,
    display: 'grid',
    placeItems: 'center',
    background: '#F1F5F9',
    fontSize: 18,
    flex: 'none',
  },
  itemMain: {
    flex: 1,
    minWidth: 0,
  },
  itemTopRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  itemName: {
    fontWeight: 700,
    fontSize: 14.5,
    color: '#0F172A',
  },
  catBadge: {
    fontSize: 11,
    fontWeight: 700,
    background: '#F1F5F9',
    color: '#475569',
    padding: '2px 7px',
    borderRadius: 6,
  },
  itemMeta: {
    color: '#64748B',
    fontSize: 11.5,
    marginTop: 3,
  },
  itemSplit: {
    color: ACCENT_DARK,
    fontSize: 11.5,
    fontWeight: 600,
    marginTop: 3,
  },
  itemRight: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-end',
    gap: 4,
    flex: 'none',
  },
  itemAmount: {
    fontWeight: 800,
    fontSize: 15,
    color: '#0F172A',
  },
  ownerActions: {
    display: 'flex',
    gap: 4,
  },
  iconAction: {
    width: 32,
    height: 32,
    borderRadius: 8,
    border: '1px solid #E2E8F0',
    background: '#F8FAFC',
    cursor: 'pointer',
    fontSize: 13,
    display: 'grid',
    placeItems: 'center',
  },
  editCard: {
    background: '#F8FAFC',
    border: `1.5px solid ${ACCENT}`,
    borderRadius: 14,
    padding: 12,
  },
  editHeader: {
    fontSize: 13,
    fontWeight: 800,
    color: ACCENT_DARK,
    marginBottom: 8,
  },
  editInput: {
    width: '100%',
    minHeight: 40,
    border: '1px solid #CBD5E1',
    borderRadius: 10,
    padding: '0 10px',
    fontSize: 14,
    background: '#FFFFFF',
    marginBottom: 8,
  },
  editRow: {
    display: 'flex',
    gap: 8,
  },
  splitLabel: {
    fontSize: 12,
    fontWeight: 700,
    color: '#475569',
    marginBottom: 6,
  },
  splitChecks: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 10,
  },
  checkPill: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 5,
    background: '#FFFFFF',
    border: '1px solid #CBD5E1',
    borderRadius: 8,
    padding: '4px 9px',
    fontSize: 12.5,
    fontWeight: 600,
    cursor: 'pointer',
  },
  editActions: {
    display: 'flex',
    gap: 8,
  },
  saveBtn: {
    flex: 1,
    minHeight: 38,
    border: 'none',
    borderRadius: 9,
    background: ACCENT,
    color: '#FFFFFF',
    fontWeight: 700,
    fontSize: 13.5,
    cursor: 'pointer',
  },
  cancelBtn: {
    minHeight: 38,
    border: '1px solid #CBD5E1',
    borderRadius: 9,
    background: '#FFFFFF',
    color: '#475569',
    fontWeight: 700,
    fontSize: 13.5,
    padding: '0 14px',
    cursor: 'pointer',
  },
  settlementCard: {
    marginTop: 14,
    background: '#ECFDF5',
    border: '1px solid #A7F3D0',
    borderRadius: 14,
    padding: 12,
  },
  settlementTitle: {
    fontSize: 13,
    fontWeight: 800,
    color: '#065F46',
    marginBottom: 8,
  },
  settlementRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    fontSize: 13.5,
    color: '#064E3B',
    padding: '4px 0',
  },
  settlementAmt: {
    fontWeight: 800,
  },
  totalBar: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 14,
    paddingTop: 14,
    borderTop: '1px solid #E2E8F0',
    fontWeight: 800,
    fontSize: 16,
    color: '#0F172A',
  },
  bottomBar: {
    position: 'fixed',
    left: 0,
    right: 0,
    bottom: 0,
    background: 'rgba(255, 255, 255, 0.98)',
    borderTop: '1px solid #E2E8F0',
    padding: '10px 12px calc(10px + env(safe-area-inset-bottom, 0px))',
    display: 'flex',
    justifyContent: 'center',
    zIndex: 50,
    boxShadow: '0 -6px 20px rgba(15, 23, 42, 0.06)',
  },
  bottomInner: {
    width: '100%',
    maxWidth: 520,
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
  },
  splitDrawer: {
    background: '#F8FAFC',
    border: '1px solid #CBD5E1',
    borderRadius: 12,
    padding: '8px 10px',
  },
  splitDrawerTitle: {
    fontSize: 12,
    fontWeight: 700,
    color: '#334155',
    marginBottom: 6,
  },
  bottomRow1: {
    display: 'flex',
    gap: 8,
  },
  bottomTitleInput: {
    flex: 2,
    minWidth: 0,
    minHeight: 44,
    border: '1px solid #CBD5E1',
    borderRadius: 11,
    padding: '0 12px',
    fontSize: 15,
    background: '#F8FAFC',
    outline: 'none',
  },
  bottomAmtInput: {
    flex: 1,
    minWidth: 95,
    minHeight: 44,
    border: '1px solid #CBD5E1',
    borderRadius: 11,
    padding: '0 10px',
    fontSize: 15,
    fontWeight: 700,
    background: '#F8FAFC',
    outline: 'none',
  },
  bottomRow2: {
    display: 'flex',
    gap: 8,
  },
  bottomCatSelect: {
    flex: 1,
    minWidth: 0,
    minHeight: 42,
    border: '1px solid #CBD5E1',
    borderRadius: 11,
    padding: '0 10px',
    fontSize: 13.5,
    fontWeight: 600,
    background: '#F8FAFC',
  },
  splitToggleBtn: {
    minHeight: 42,
    border: '1px solid #CBD5E1',
    borderRadius: 11,
    padding: '0 11px',
    fontSize: 13,
    fontWeight: 700,
    background: '#FFFFFF',
    color: '#334155',
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  },
  bottomAddBtn: {
    minHeight: 42,
    minWidth: 82,
    border: 'none',
    borderRadius: 11,
    background: ACCENT,
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: 700,
    cursor: 'pointer',
    display: 'grid',
    placeItems: 'center',
  },
};