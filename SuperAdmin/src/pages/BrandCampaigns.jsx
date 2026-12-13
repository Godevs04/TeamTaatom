import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Megaphone,
  Plus,
  RefreshCw,
  Mail,
  Smartphone,
  Send,
  X,
  Upload,
  Eye,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { motion } from 'framer-motion'
import SafeComponent from '../components/SafeComponent'
import { Card, CardContent, CardHeader, CardTitle } from '../components/Cards/index.jsx'
import { Modal, ModalHeader, ModalContent, ModalFooter } from '../components/Modals/index.jsx'
import { api } from '../services/api'
import logger from '../utils/logger'

const CATEGORIES = [
  { id: 'celebration', label: 'Celebration' },
  { id: 'birthday', label: 'Birthday' },
  { id: 'brand', label: 'Brand' },
  { id: 'new_year', label: 'New Year' },
  { id: 'milestone', label: 'Milestone' },
  { id: 'custom', label: 'Custom' },
]

const THEMES = {
  birthday: {
    layout: 'letter',
    accent: '#8B5A2B',
    ink: '#1C1410',
    paper: '#F7F1E8',
    shell: '#2A211C',
    muted: '#6B5E54',
    rule: '#C4A574',
    ctaBg: '#1C1410',
    ctaText: '#F7F1E8',
    serif: true,
  },
  celebration: {
    layout: 'editorial',
    accent: '#9A3412',
    ink: '#1C1917',
    paper: '#FFFAF5',
    shell: '#E7E0D8',
    muted: '#78716C',
    rule: '#EA580C',
    ctaBg: '#9A3412',
    ctaText: '#fff',
    serif: true,
  },
  brand: {
    layout: 'product',
    accent: '#00684A',
    ink: '#001E2B',
    paper: '#fff',
    shell: '#F5F7F8',
    muted: '#5C6C75',
    rule: '#00684A',
    ctaBg: '#00684A',
    ctaText: '#fff',
    serif: false,
  },
  new_year: {
    layout: 'noir',
    accent: '#D4AF37',
    ink: '#F5F5F4',
    paper: '#141210',
    shell: '#0A0908',
    muted: '#A8A29E',
    rule: '#D4AF37',
    ctaBg: '#D4AF37',
    ctaText: '#141210',
    serif: true,
  },
  milestone: {
    layout: 'signal',
    accent: '#0F766E',
    ink: '#0F172A',
    paper: '#fff',
    shell: '#ECFEFF',
    muted: '#64748B',
    rule: '#14B8A6',
    ctaBg: '#0F172A',
    ctaText: '#fff',
    serif: false,
  },
  custom: {
    layout: 'minimal',
    accent: '#475569',
    ink: '#0F172A',
    paper: '#fff',
    shell: '#F1F5F9',
    muted: '#64748B',
    rule: '#94A3B8',
    ctaBg: '#0F172A',
    ctaText: '#fff',
    serif: false,
  },
}

const emptyForm = () => ({
  title: '',
  headline: '',
  body: '',
  category: 'brand',
  emailSubject: '',
  channels: { email: true, popup: true },
  audience: { mode: 'all', isVerified: null, countries: '', userIds: '' },
  heroImageKey: '',
  heroImageUrl: '',
  avatarImageKey: '',
  avatarImageUrl: '',
  ctaLabel: '',
  ctaUrl: '',
  startsAt: '',
  endsAt: '',
})

const statusStyles = {
  draft: 'bg-slate-100 text-slate-700',
  scheduled: 'bg-amber-50 text-amber-800',
  active: 'bg-emerald-50 text-emerald-800',
  completed: 'bg-slate-100 text-slate-500',
  cancelled: 'bg-rose-50 text-rose-700',
}

function AudienceSummary({ audience }) {
  if (!audience || audience.mode === 'all') return 'All users'
  const bits = []
  if (audience.isVerified === true) bits.push('verified')
  if (audience.isVerified === false) bits.push('unverified')
  if (audience.countries?.length) bits.push(audience.countries.join(', '))
  if (audience.userIds?.length) bits.push(`${audience.userIds.length} user IDs`)
  return bits.length ? `Filter · ${bits.join(' · ')}` : 'Filter'
}

function CampaignPreview({ form }) {
  const theme = THEMES[form.category] || THEMES.brand
  const cat = CATEGORIES.find((c) => c.id === form.category)?.label || 'Note'
  const isNoir = theme.layout === 'noir'
  const isEditorial = theme.layout === 'editorial'
  const isProduct = theme.layout === 'product'
  const insetHero = theme.layout === 'letter' || theme.layout === 'signal'
  const bodyPreview = (form.body || 'Your message appears here with room to breathe…').slice(0, 220)

  return (
    <div className="space-y-6">
      <motion.div
        key={`email-${form.category}-${form.headline}`}
        initial={{ opacity: 0, y: 16, filter: 'blur(6px)' }}
        animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="mb-3 flex items-center justify-between">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">Email</p>
          <span className="rounded-full px-2 py-0.5 text-[10px] font-medium" style={{ background: `${theme.accent}18`, color: theme.accent }}>
            {theme.layout}
          </span>
        </div>
        <div
          className="relative overflow-hidden rounded-2xl shadow-[0_24px_60px_-28px_rgba(15,23,42,0.45)] ring-1 ring-black/5"
          style={{
            background: isNoir
              ? `radial-gradient(120% 80% at 50% 0%, ${theme.accent}22, ${theme.shell})`
              : `linear-gradient(160deg, ${theme.shell} 0%, #e8e8ea 100%)`,
          }}
        >
          <div className="pointer-events-none absolute -right-8 -top-8 h-32 w-32 rounded-full opacity-30 blur-2xl" style={{ background: theme.accent }} />
          <div className="p-5 sm:p-6">
            <div
              className="overflow-hidden rounded-xl shadow-lg"
              style={{
                background: theme.paper,
                boxShadow: isNoir ? '0 0 0 1px #2A2622' : '0 1px 0 rgba(255,255,255,0.7) inset, 0 18px 40px -24px rgba(0,0,0,0.35)',
                borderLeft: isEditorial ? `3px solid ${theme.rule}` : undefined,
              }}
            >
              {isProduct ? (
                <div style={{ background: theme.ink }}>
                  <div className="flex items-center justify-between px-5 py-3.5">
                    <span className="text-[13px] font-semibold tracking-wide text-white">Taatom</span>
                    <span className="text-[10px] uppercase tracking-wider text-white/50">{cat}</span>
                  </div>
                  <div className="h-[3px]" style={{ background: `linear-gradient(90deg, ${theme.accent}, ${theme.accent}00)` }} />
                </div>
              ) : (
                <div className={`px-5 pt-5 ${isNoir ? 'text-center' : ''}`}>
                  <span
                    className="text-[11px] font-semibold uppercase tracking-[0.2em]"
                    style={{ color: isNoir ? theme.rule : theme.accent }}
                  >
                    Taatom
                  </span>
                  {(theme.layout === 'letter' || theme.layout === 'noir') && (
                    <div
                      className={`mt-4 h-px ${isNoir ? 'mx-auto' : ''}`}
                      style={{ width: 56, background: `linear-gradient(90deg, transparent, ${theme.rule}, transparent)` }}
                    />
                  )}
                </div>
              )}
              {form.heroImageUrl ? (
                <motion.img
                  initial={{ scale: 1.04, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ duration: 0.55 }}
                  src={form.heroImageUrl}
                  alt=""
                  className={
                    insetHero
                      ? 'mx-5 mt-4 max-h-36 w-[calc(100%-2.5rem)] rounded-lg object-cover'
                      : 'mt-4 max-h-40 w-full object-cover'
                  }
                />
              ) : null}
              <div className={`px-5 pb-6 pt-4 ${isNoir ? 'text-center' : ''}`}>
                <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.18em]" style={{ color: theme.accent }}>
                  {cat}
                </p>
                <h3
                  className={`mb-3 text-[22px] leading-[1.2] ${
                    theme.serif ? 'font-serif font-normal' : 'font-semibold tracking-tight'
                  }`}
                  style={{ color: theme.ink }}
                >
                  {form.headline || 'Your headline'}
                </h3>
                <p className="whitespace-pre-wrap text-[13px] leading-relaxed" style={{ color: theme.muted }}>
                  {bodyPreview}
                </p>
                {form.avatarImageUrl ? (
                  <div className={`mt-5 flex items-center gap-3 ${isNoir ? 'justify-center' : ''}`}>
                    <img src={form.avatarImageUrl} alt="" className="h-10 w-10 rounded-full object-cover ring-2 ring-white/80" />
                    <span className="text-xs" style={{ color: theme.muted }}>The Taatom team</span>
                  </div>
                ) : null}
                {form.ctaLabel ? (
                  <motion.span
                    layout
                    className="mt-5 inline-flex rounded px-4 py-2.5 text-xs font-semibold tracking-wide shadow-sm"
                    style={{ background: theme.ctaBg, color: theme.ctaText }}
                  >
                    {form.ctaLabel}
                  </motion.span>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      </motion.div>

      <motion.div
        key={`popup-${form.category}-${form.headline}`}
        initial={{ opacity: 0, y: 24, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.5, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
      >
        <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">In-app popup</p>
        <div className="flex justify-center">
          <div className="relative w-full max-w-[280px]">
            <div
              className="absolute inset-0 rounded-[2rem] opacity-60 blur-2xl"
              style={{ background: `radial-gradient(circle at 50% 30%, ${theme.accent}55, transparent 70%)` }}
            />
            <div className="relative overflow-hidden rounded-[1.75rem] border border-slate-800/80 bg-slate-900 p-2 shadow-2xl">
              <div className="mb-2 flex justify-center">
                <div className="h-1.5 w-16 rounded-full bg-slate-700" />
              </div>
              <div
                className="overflow-hidden rounded-[1.25rem]"
                style={{
                  background: theme.paper,
                  borderLeft: isEditorial ? `3px solid ${theme.rule}` : undefined,
                }}
              >
                {isProduct ? (
                  <div style={{ background: theme.ink }}>
                    <div className="px-4 py-2.5 text-[11px] font-semibold text-white">Taatom</div>
                    <div className="h-[2px]" style={{ background: theme.accent }} />
                  </div>
                ) : null}
                {form.heroImageUrl ? (
                  <img
                    src={form.heroImageUrl}
                    alt=""
                    className={insetHero ? 'mx-3 mt-3 h-28 w-[calc(100%-1.5rem)] rounded-lg object-cover' : 'h-32 w-full object-cover'}
                  />
                ) : (
                  <div
                    className="h-20 w-full"
                    style={{
                      background: `linear-gradient(135deg, ${theme.accent}33, ${theme.paper} 60%)`,
                    }}
                  />
                )}
                <div className={`px-4 py-4 ${isNoir ? 'text-center' : ''}`}>
                  {form.avatarImageUrl ? (
                    <img
                      src={form.avatarImageUrl}
                      alt=""
                      className={`mb-3 h-11 w-11 rounded-full object-cover shadow-md ring-2 ${isNoir ? 'mx-auto' : ''}`}
                      style={{ borderColor: theme.paper }}
                    />
                  ) : null}
                  <p className="mb-1.5 text-[9px] font-bold uppercase tracking-[0.2em]" style={{ color: theme.accent }}>
                    {cat}
                  </p>
                  <h3
                    className={`mb-2 text-[17px] leading-snug ${
                      theme.serif ? 'font-serif font-normal' : 'font-semibold tracking-tight'
                    }`}
                    style={{ color: theme.ink }}
                  >
                    {form.headline || 'Your headline'}
                  </h3>
                  <p className="mb-4 text-[12px] leading-relaxed" style={{ color: theme.muted }}>
                    {bodyPreview.slice(0, 120)}
                  </p>
                  <div className={`flex flex-col gap-2 ${isNoir ? 'items-stretch' : ''}`}>
                    {form.ctaLabel ? (
                      <span
                        className="rounded-md px-3 py-2.5 text-center text-[11px] font-semibold"
                        style={{ background: theme.ctaBg, color: theme.ctaText }}
                      >
                        {form.ctaLabel}
                      </span>
                    ) : null}
                    <span
                      className="rounded-md border px-3 py-2 text-center text-[11px] font-semibold"
                      style={{ color: theme.ink, borderColor: isNoir ? '#3F3A36' : '#e2e8f0' }}
                    >
                      Dismiss
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  )
}

const BrandCampaigns = () => {
  const [campaigns, setCampaigns] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const [composerOpen, setComposerOpen] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState(emptyForm())
  const [audienceCount, setAudienceCount] = useState(null)
  const [uploading, setUploading] = useState(null)
  const [confirmDialog, setConfirmDialog] = useState(null)
  const isMountedRef = useRef(true)

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
    }
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.get('/api/v1/superadmin/brand-campaigns')
      const data = res.data?.data || res.data
      if (isMountedRef.current) {
        setCampaigns(data?.campaigns || [])
      }
    } catch (error) {
      logger.error('Failed to load brand campaigns', error)
      toast.error('Failed to load campaigns')
    } finally {
      if (isMountedRef.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const audiencePayload = useMemo(() => {
    const mode = form.audience.mode === 'filter' ? 'filter' : 'all'
    const countries = String(form.audience.countries || '')
      .split(/[,\n]/)
      .map((s) => s.trim())
      .filter(Boolean)
    const userIds = String(form.audience.userIds || '')
      .split(/[,\n\s]+/)
      .map((s) => s.trim())
      .filter(Boolean)
    return {
      mode,
      isVerified: form.audience.isVerified,
      countries,
      userIds,
    }
  }, [form.audience])

  const refreshAudienceCount = useCallback(async () => {
    try {
      const res = await api.post('/api/v1/superadmin/brand-campaigns/preview-audience', {
        audience: audiencePayload,
      })
      const data = res.data?.data || res.data
      setAudienceCount(data?.count ?? null)
    } catch (error) {
      setAudienceCount(null)
      logger.debug('audience preview failed', error)
    }
  }, [audiencePayload])

  useEffect(() => {
    if (!composerOpen) return undefined
    const t = setTimeout(() => {
      refreshAudienceCount()
    }, 400)
    return () => clearTimeout(t)
  }, [composerOpen, refreshAudienceCount])

  const openCreate = () => {
    setEditingId(null)
    setForm(emptyForm())
    setAudienceCount(null)
    setComposerOpen(true)
  }

  const openEdit = (c) => {
    setEditingId(c._id)
    setForm({
      title: c.title || '',
      headline: c.headline || '',
      body: c.body || '',
      category: c.category || 'brand',
      emailSubject: c.emailSubject || '',
      channels: {
        email: !!c.channels?.email,
        popup: !!c.channels?.popup,
      },
      audience: {
        mode: c.audience?.mode || 'all',
        isVerified: c.audience?.isVerified ?? null,
        countries: (c.audience?.countries || []).join(', '),
        userIds: (c.audience?.userIds || []).map(String).join('\n'),
      },
      heroImageKey: c.heroImageKey || '',
      heroImageUrl: c.heroImageUrl || '',
      avatarImageKey: c.avatarImageKey || '',
      avatarImageUrl: c.avatarImageUrl || '',
      ctaLabel: c.ctaLabel || '',
      ctaUrl: c.ctaUrl || '',
      startsAt: c.startsAt ? new Date(c.startsAt).toISOString().slice(0, 16) : '',
      endsAt: c.endsAt ? new Date(c.endsAt).toISOString().slice(0, 16) : '',
    })
    setComposerOpen(true)
  }

  const setField = (key, value) => setForm((prev) => ({ ...prev, [key]: value }))

  const buildBody = () => ({
    title: form.title,
    headline: form.headline,
    body: form.body,
    category: form.category,
    emailSubject: form.emailSubject,
    channels: form.channels,
    audience: audiencePayload,
    heroImageKey: form.heroImageKey,
    heroImageUrl: form.heroImageUrl,
    avatarImageKey: form.avatarImageKey,
    avatarImageUrl: form.avatarImageUrl,
    ctaLabel: form.ctaLabel,
    ctaUrl: form.ctaUrl,
    startsAt: form.startsAt ? new Date(form.startsAt).toISOString() : null,
    endsAt: form.endsAt ? new Date(form.endsAt).toISOString() : null,
  })

  const saveDraft = async () => {
    if (savingRef.current) return
    savingRef.current = true
    setSaving(true)
    try {
      const body = buildBody()
      if (editingId) {
        await api.put(`/api/v1/superadmin/brand-campaigns/${editingId}`, body)
        toast.success('Draft updated')
      } else {
        const res = await api.post('/api/v1/superadmin/brand-campaigns', body)
        const created = res.data?.data?.campaign || res.data?.campaign
        if (created?._id) setEditingId(created._id)
        toast.success('Draft saved')
      }
      await load()
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to save')
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  const executePublish = async () => {
    if (savingRef.current) return
    savingRef.current = true
    setSaving(true)
    try {
      let id = editingId
      const body = buildBody()
      if (!id) {
        const res = await api.post('/api/v1/superadmin/brand-campaigns', body)
        id = res.data?.data?.campaign?._id || res.data?.campaign?._id
      } else {
        await api.put(`/api/v1/superadmin/brand-campaigns/${id}`, body)
      }
      if (!id) throw new Error('Missing campaign id')
      await api.post(`/api/v1/superadmin/brand-campaigns/${id}/publish`)
      toast.success('Campaign published')
      setConfirmDialog(null)
      setComposerOpen(false)
      await load()
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to publish')
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  const requestPublish = async () => {
    if (!form.channels.email && !form.channels.popup) {
      toast.error('Select at least one channel: email or popup')
      return
    }
    if (!form.title?.trim() || !form.headline?.trim() || !form.body?.trim()) {
      toast.error('Title, headline, and body are required')
      return
    }
    let count = audienceCount
    try {
      const res = await api.post('/api/v1/superadmin/brand-campaigns/preview-audience', {
        audience: audiencePayload,
      })
      count = res.data?.data?.count ?? res.data?.count ?? count
      setAudienceCount(count)
    } catch (_) {
      /* keep prior estimate */
    }
    setConfirmDialog({
      kind: 'publish',
      title: 'Publish this campaign?',
      description:
        'Once live, this draft cannot be edited while active. Cancel later if you need to stop the popup.',
      emailCount: form.channels.email ? count : null,
      showPopup: !!form.channels.popup,
      confirmLabel: 'Publish now',
      danger: false,
      onConfirm: executePublish,
    })
  }

  const cancelCampaign = (id) => {
    setConfirmDialog({
      kind: 'cancel',
      title: 'Cancel this campaign?',
      description: 'In-app popups will stop showing for users who have not dismissed it yet.',
      confirmLabel: 'Cancel campaign',
      danger: true,
      onConfirm: async () => {
        try {
          await api.post(`/api/v1/superadmin/brand-campaigns/${id}/cancel`)
          toast.success('Cancelled')
          setConfirmDialog(null)
          await load()
        } catch (error) {
          toast.error(error.response?.data?.message || 'Failed to cancel')
        }
      },
    })
  }

  const deleteCampaign = (id) => {
    setConfirmDialog({
      kind: 'delete',
      title: 'Delete this draft?',
      description: 'This permanently removes the draft. This cannot be undone.',
      confirmLabel: 'Delete draft',
      danger: true,
      onConfirm: async () => {
        try {
          await api.delete(`/api/v1/superadmin/brand-campaigns/${id}`)
          toast.success('Deleted')
          setConfirmDialog(null)
          await load()
        } catch (error) {
          toast.error(error.response?.data?.message || 'Failed to delete')
        }
      },
    })
  }

  const uploadImage = async (field, file) => {
    if (!file) return
    setUploading(field)
    try {
      const fd = new FormData()
      fd.append('image', file)
      const res = await api.post('/api/v1/superadmin/brand-campaigns/upload-image', fd)
      const data = res.data?.data || res.data
      if (field === 'hero') {
        setForm((prev) => ({
          ...prev,
          heroImageKey: data.storageKey || '',
          heroImageUrl: data.url || '',
        }))
      } else {
        setForm((prev) => ({
          ...prev,
          avatarImageKey: data.storageKey || '',
          avatarImageUrl: data.url || '',
        }))
      }
      toast.success('Image uploaded')
    } catch (error) {
      toast.error(error.response?.data?.message || 'Upload failed')
    } finally {
      setUploading(null)
    }
  }

  return (
    <SafeComponent>
      <div className="space-y-6 p-4 md:p-6">
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-2xl bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 px-6 py-8 text-white shadow-lg"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="mb-2 flex items-center gap-2 text-slate-300">
                <Megaphone className="h-5 w-5" />
                <span className="text-xs font-semibold uppercase tracking-wider">Brand</span>
              </div>
              <h1 className="font-serif text-3xl font-normal tracking-tight">Campaigns</h1>
              <p className="mt-2 max-w-xl text-sm text-slate-300">
                Celebrations, birthdays, and brand moments — email and/or in-app popup. Separate from
                downtime notices.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={load}
                className="inline-flex items-center gap-2 rounded-lg border border-white/20 px-3 py-2 text-sm hover:bg-white/10"
              >
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
              <button
                type="button"
                onClick={openCreate}
                className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-100"
              >
                <Plus className="h-4 w-4" />
                New campaign
              </button>
            </div>
          </div>
        </motion.div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">All campaigns</CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <p className="text-sm text-slate-500">Loading…</p>
            ) : campaigns.length === 0 ? (
              <p className="text-sm text-slate-500">No campaigns yet. Create one to email or show a popup.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                      <th className="py-2 pr-4 font-semibold">Campaign</th>
                      <th className="py-2 pr-4 font-semibold">Status</th>
                      <th className="py-2 pr-4 font-semibold">Channels</th>
                      <th className="py-2 pr-4 font-semibold">Audience</th>
                      <th className="py-2 pr-4 font-semibold">Stats</th>
                      <th className="py-2 font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {campaigns.map((c) => (
                      <tr key={c._id} className="border-b border-slate-100 align-top">
                        <td className="py-3 pr-4">
                          <div className="font-medium text-slate-900">{c.title}</div>
                          <div className="text-xs text-slate-500">
                            {CATEGORIES.find((x) => x.id === c.category)?.label || c.category} ·{' '}
                            {c.headline}
                          </div>
                        </td>
                        <td className="py-3 pr-4">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${statusStyles[c.status] || statusStyles.draft}`}
                          >
                            {c.status}
                          </span>
                        </td>
                        <td className="py-3 pr-4">
                          <div className="flex flex-wrap gap-1">
                            {c.channels?.email ? (
                              <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[11px]">
                                <Mail className="h-3 w-3" /> Email
                              </span>
                            ) : null}
                            {c.channels?.popup ? (
                              <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[11px]">
                                <Smartphone className="h-3 w-3" /> Popup
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td className="py-3 pr-4 text-xs text-slate-600">
                          <AudienceSummary audience={c.audience} />
                        </td>
                        <td className="py-3 pr-4 text-xs text-slate-600">
                          <div>Email {c.stats?.emailSent ?? 0}/{c.stats?.emailQueued ?? 0}</div>
                          <div>
                            Popup {c.stats?.popupFetches ?? 0} shown · {c.stats?.popupDismissals ?? 0}{' '}
                            dismissed
                          </div>
                        </td>
                        <td className="py-3">
                          <div className="flex flex-wrap gap-2">
                            {c.status === 'draft' || c.status === 'scheduled' ? (
                              <button
                                type="button"
                                className="text-xs font-semibold text-slate-800 underline"
                                onClick={() => openEdit(c)}
                              >
                                Edit
                              </button>
                            ) : null}
                            {c.status === 'active' ? (
                              <button
                                type="button"
                                className="text-xs font-semibold text-rose-700 underline"
                                onClick={() => cancelCampaign(c._id)}
                              >
                                Cancel
                              </button>
                            ) : null}
                            {c.status !== 'active' ? (
                              <button
                                type="button"
                                className="text-xs font-semibold text-slate-500 underline"
                                onClick={() => deleteCampaign(c._id)}
                              >
                                Delete
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        {composerOpen ? (
          <motion.div
            className="fixed inset-0 z-50 flex items-stretch justify-end"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.2 }}
          >
            <button
              type="button"
              className="absolute inset-0 bg-slate-950/50 backdrop-blur-[3px]"
              aria-label="Close composer"
              onClick={() => setComposerOpen(false)}
            />
            <motion.div
              initial={{ x: 40, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 280, damping: 28 }}
              className="relative flex h-full w-full max-w-5xl flex-col bg-white shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-slate-200/80 bg-gradient-to-r from-slate-50 to-white px-5 py-4">
                <div>
                  <h2 className="font-serif text-xl font-normal tracking-tight text-slate-900">
                    {editingId ? 'Edit campaign' : 'New campaign'}
                  </h2>
                  <p className="text-xs text-slate-500">Compose once — live email & popup preview on the right.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setComposerOpen(false)}
                  className="rounded-full p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
                  aria-label="Close"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="grid flex-1 grid-cols-1 overflow-hidden lg:grid-cols-2">
                <div className="space-y-4 overflow-y-auto border-r border-slate-100 p-5">
                  <label className="block text-sm">
                    <span className="mb-1 block font-medium text-slate-700">Internal title</span>
                    <input
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2.5 text-sm outline-none ring-slate-900/10 transition focus:bg-white focus:ring-2"
                      value={form.title}
                      onChange={(e) => setField('title', e.target.value)}
                      placeholder="CEO birthday 2026"
                    />
                  </label>
                  <div>
                    <p className="mb-2 text-sm font-medium text-slate-700">Category</p>
                    <div className="flex flex-wrap gap-2">
                      {CATEGORIES.map((c) => {
                        const t = THEMES[c.id] || THEMES.custom
                        const active = form.category === c.id
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => setField('category', c.id)}
                            className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-all ${
                              active ? 'text-white shadow-md scale-105' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                            }`}
                            style={active ? { background: t.accent } : undefined}
                          >
                            {c.label}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                  <label className="block text-sm">
                    <span className="mb-1 block font-medium text-slate-700">Headline</span>
                    <input
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      value={form.headline}
                      onChange={(e) => setField('headline', e.target.value)}
                      placeholder="Happy birthday, Alex"
                    />
                  </label>
                  <label className="block text-sm">
                    <span className="mb-1 block font-medium text-slate-700">Body</span>
                    <textarea
                      className="min-h-[120px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      value={form.body}
                      onChange={(e) => setField('body', e.target.value)}
                      placeholder="Short message for email and popup…"
                    />
                  </label>
                  <label className="block text-sm">
                    <span className="mb-1 block font-medium text-slate-700">Email subject (optional)</span>
                    <input
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      value={form.emailSubject}
                      onChange={(e) => setField('emailSubject', e.target.value)}
                      placeholder="Defaults to headline"
                    />
                  </label>

                  <div>
                    <p className="mb-2 text-sm font-medium text-slate-700">Channels</p>
                    <div className="flex flex-wrap gap-4 text-sm">
                      <label className="inline-flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={!!form.channels.email}
                          onChange={(e) =>
                            setField('channels', { ...form.channels, email: e.target.checked })
                          }
                        />
                        Email
                      </label>
                      <label className="inline-flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={!!form.channels.popup}
                          onChange={(e) =>
                            setField('channels', { ...form.channels, popup: e.target.checked })
                          }
                        />
                        In-app popup (mobile + web)
                      </label>
                    </div>
                  </div>

                  <div>
                    <p className="mb-2 text-sm font-medium text-slate-700">Audience</p>
                    <div className="mb-2 flex gap-4 text-sm">
                      <label className="inline-flex items-center gap-2">
                        <input
                          type="radio"
                          checked={form.audience.mode === 'all'}
                          onChange={() =>
                            setForm((p) => ({ ...p, audience: { ...p.audience, mode: 'all' } }))
                          }
                        />
                        All users
                      </label>
                      <label className="inline-flex items-center gap-2">
                        <input
                          type="radio"
                          checked={form.audience.mode === 'filter'}
                          onChange={() =>
                            setForm((p) => ({ ...p, audience: { ...p.audience, mode: 'filter' } }))
                          }
                        />
                        Filtered
                      </label>
                    </div>
                    {form.audience.mode === 'filter' ? (
                      <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                        <label className="flex items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            checked={form.audience.isVerified === true}
                            onChange={(e) =>
                              setForm((p) => ({
                                ...p,
                                audience: {
                                  ...p.audience,
                                  isVerified: e.target.checked ? true : null,
                                },
                              }))
                            }
                          />
                          Verified only
                        </label>
                        <label className="block text-sm">
                          <span className="mb-1 block text-xs text-slate-600">
                            Countries (comma-separated; matches nationality / current country)
                          </span>
                          <input
                            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm"
                            value={form.audience.countries}
                            onChange={(e) =>
                              setForm((p) => ({
                                ...p,
                                audience: { ...p.audience, countries: e.target.value },
                              }))
                            }
                            placeholder="India, UAE"
                          />
                        </label>
                        <label className="block text-sm">
                          <span className="mb-1 block text-xs text-slate-600">User IDs (one per line)</span>
                          <textarea
                            className="min-h-[72px] w-full rounded border border-slate-300 px-2 py-1.5 font-mono text-xs"
                            value={form.audience.userIds}
                            onChange={(e) =>
                              setForm((p) => ({
                                ...p,
                                audience: { ...p.audience, userIds: e.target.value },
                              }))
                            }
                          />
                        </label>
                      </div>
                    ) : null}
                    <p className="mt-2 text-xs text-slate-500">
                      Estimated recipients:{' '}
                      <strong>{audienceCount == null ? '…' : audienceCount}</strong>
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="block text-sm">
                      <span className="mb-1 block font-medium text-slate-700">CTA label</span>
                      <input
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        value={form.ctaLabel}
                        onChange={(e) => setField('ctaLabel', e.target.value)}
                      />
                    </label>
                    <label className="block text-sm">
                      <span className="mb-1 block font-medium text-slate-700">CTA URL</span>
                      <input
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        value={form.ctaUrl}
                        onChange={(e) => setField('ctaUrl', e.target.value)}
                        placeholder="https://"
                      />
                    </label>
                    <label className="block text-sm">
                      <span className="mb-1 block font-medium text-slate-700">Popup starts</span>
                      <input
                        type="datetime-local"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        value={form.startsAt}
                        onChange={(e) => setField('startsAt', e.target.value)}
                      />
                    </label>
                    <label className="block text-sm">
                      <span className="mb-1 block font-medium text-slate-700">Popup ends</span>
                      <input
                        type="datetime-local"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        value={form.endsAt}
                        onChange={(e) => setField('endsAt', e.target.value)}
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <p className="mb-1 text-sm font-medium text-slate-700">Hero image</p>
                      <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-xs text-slate-600 hover:bg-slate-50">
                        <Upload className="h-3.5 w-3.5" />
                        {uploading === 'hero' ? 'Uploading…' : 'Upload'}
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => uploadImage('hero', e.target.files?.[0])}
                        />
                      </label>
                      {form.heroImageUrl ? (
                        <button
                          type="button"
                          className="ml-2 text-xs text-rose-600 underline"
                          onClick={() =>
                            setForm((p) => ({ ...p, heroImageKey: '', heroImageUrl: '' }))
                          }
                        >
                          Clear
                        </button>
                      ) : null}
                    </div>
                    <div>
                      <p className="mb-1 text-sm font-medium text-slate-700">Avatar / profile</p>
                      <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-xs text-slate-600 hover:bg-slate-50">
                        <Upload className="h-3.5 w-3.5" />
                        {uploading === 'avatar' ? 'Uploading…' : 'Upload'}
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => uploadImage('avatar', e.target.files?.[0])}
                        />
                      </label>
                      {form.avatarImageUrl ? (
                        <button
                          type="button"
                          className="ml-2 text-xs text-rose-600 underline"
                          onClick={() =>
                            setForm((p) => ({ ...p, avatarImageKey: '', avatarImageUrl: '' }))
                          }
                        >
                          Clear
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className="overflow-y-auto bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-slate-100 via-slate-50 to-slate-100/80 p-5">
                  <div className="mb-4 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                    <Eye className="h-3.5 w-3.5" />
                    Live preview
                  </div>
                  <CampaignPreview form={form} />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200/80 bg-white/90 px-5 py-4 backdrop-blur">
                <button
                  type="button"
                  className="rounded-xl px-4 py-2 text-sm text-slate-600 hover:bg-slate-100"
                  onClick={() => setComposerOpen(false)}
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={saveDraft}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
                >
                  Save draft
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={requestPublish}
                  className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-slate-900/20 transition hover:bg-slate-800 hover:shadow-xl disabled:opacity-60"
                >
                  <Send className="h-4 w-4" />
                  Publish
                </button>
              </div>
            </motion.div>
          </motion.div>
        ) : null}

        <Modal
          isOpen={!!confirmDialog}
          onClose={() => {
            if (!saving) setConfirmDialog(null)
          }}
          className="!max-w-md"
          zIndex={80}
        >
          <ModalHeader
            onClose={() => {
              if (!saving) setConfirmDialog(null)
            }}
          >
            {confirmDialog?.title || 'Confirm'}
          </ModalHeader>
          <ModalContent className="!bg-white space-y-4">
            <p className="text-sm leading-relaxed text-slate-600">
              {confirmDialog?.description}
            </p>
            {confirmDialog?.kind === 'publish' ? (
              <ul className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
                {confirmDialog.emailCount != null ? (
                  <li className="flex items-start gap-2">
                    <Mail className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                    <span>
                      Email about{' '}
                      <strong className="font-semibold text-slate-900">
                        {confirmDialog.emailCount.toLocaleString()}
                      </strong>{' '}
                      users
                      {audiencePayload.mode === 'filter' ? ' (filtered)' : ''}
                    </span>
                  </li>
                ) : null}
                {confirmDialog.showPopup ? (
                  <li className="flex items-start gap-2">
                    <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                    <span>In-app popup on mobile and web until dismissed or ended</span>
                  </li>
                ) : null}
                {!form.channels.email && !confirmDialog.showPopup ? (
                  <li className="text-rose-600">No channels selected</li>
                ) : null}
              </ul>
            ) : null}
          </ModalContent>
          <ModalFooter className="gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => setConfirmDialog(null)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              Keep editing
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => confirmDialog?.onConfirm?.()}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-60 ${
                confirmDialog?.danger
                  ? 'bg-rose-600 hover:bg-rose-700'
                  : 'bg-slate-900 hover:bg-slate-800'
              }`}
            >
              {confirmDialog?.kind === 'publish' ? <Send className="h-4 w-4" /> : null}
              {saving ? 'Working…' : confirmDialog?.confirmLabel || 'Confirm'}
            </button>
          </ModalFooter>
        </Modal>
      </div>
    </SafeComponent>
  )
}

export default BrandCampaigns
