import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Check, Copy, ExternalLink, ImagePlus, LoaderCircle, Pencil, Play, Plus, Send, Trash2, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router'
import { imageToPostDataUrl } from './imageData'
import {
  IMAGES_PER_POST, PostToXError, connectX, disconnectX, findPostByLink, forgetThread, getInstagramPosts, getSocialStatus, parseHashtags, removePost, saveTemplate, startThread, stepThread, suggestHashtagSet, withoutWrongMentions,
  type InstagramMedia, type InstagramPost, type PostTemplate, type SocialStatus, type XThread,
} from './postToX'
import { ActionSheet } from './ui/ActionSheet'
import { BottomNavigation, ProductImage, ScreenHeader, SkeletonLine } from './ui/components'
import { confirmDialog, confirmDiscard } from './ui/confirm'

// On this computer the skill must use the local database, not the live one.
const SKILL_COMMAND = ['localhost', '127.0.0.1'].includes(window.location.hostname) ? '/post-to-x local' : '/post-to-x'

function useErrorText() {
  const { t } = useTranslation()
  return useCallback((error: unknown) => {
    const code = error instanceof PostToXError ? error.code : 'server'
    const detail = error instanceof PostToXError && error.detail ? ` (${error.detail})` : ''
    return `${t(`postX.error.${code}`, { defaultValue: t('postX.error.server') })}${detail}`
  }, [t])
}

function CopyCommand({ command }: { command: string }) {
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)
  return <button type="button" className="btn btn-primary" onClick={() => void navigator.clipboard.writeText(command).then(() => setCopied(true)).catch(() => {})}>{copied ? <Check size={16} /> : <Copy size={16} />}{t(copied ? 'postX.copied' : 'postX.copyCommand', { command: SKILL_COMMAND })}</button>
}

/** Edits the hashtag sets and the closing post shared by every thread. */
function TemplateSheet({ template, onSaved, onClose }: { template: PostTemplate; onSaved: (template: PostTemplate) => void; onClose: () => void }) {
  const { t } = useTranslation()
  const errorText = useErrorText()
  const [sets, setSets] = useState(() => template.hashtagSets.map((set, id) => ({ id, name: set.name, tags: set.tags.join(' ') })))
  const [closingText, setClosingText] = useState(template.closingText)
  const [images, setImages] = useState(template.closingImages)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [dirty, setDirty] = useState(false)
  const nextId = useRef(sets.length)

  const close = async () => { if (!saving && (!dirty || await confirmDiscard(t('postX.discard')))) onClose() }
  const editSet = (id: number, change: { name?: string; tags?: string }) => { setDirty(true); setSets((current) => current.map((set) => set.id === id ? { ...set, ...change } : set)) }
  const addImage = async (file?: File) => {
    if (!file) return
    setError('')
    try {
      const image = await imageToPostDataUrl(file)
      setImages((current) => [...current, image].slice(0, 4))
      setDirty(true)
    } catch { setError(t('postX.error.image_failed')) }
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      onSaved(await saveTemplate({ hashtagSets: sets.map((set) => ({ name: set.name.trim(), tags: parseHashtags(set.tags) })), closingText, closingImages: images }))
    } catch (failure) {
      setError(errorText(failure))
      setSaving(false)
    }
  }

  return (
    <ActionSheet title={t('postX.template')} labelId="post-x-template" onClose={() => void close()}>
      <form className="order-form post-x-template" onSubmit={submit}>
        {sets.map((set) => (
          <section key={set.id} className="stock-section">
            <div className="post-x-set-head">
              <input value={set.name} required maxLength={40} aria-label={t('postX.setName')} placeholder={t('postX.setName')} onChange={(event) => editSet(set.id, { name: event.target.value })} />
              {sets.length > 1 && <button type="button" className="icon-button" aria-label={`${t('postX.removeSet')} ${set.name}`} onClick={() => { setDirty(true); setSets((current) => current.filter((item) => item.id !== set.id)) }}><Trash2 size={18} /></button>}
            </div>
            <textarea rows={3} value={set.tags} aria-label={`${t('postX.setTags')} ${set.name}`} placeholder="#hashtag" onChange={(event) => editSet(set.id, { tags: event.target.value })} />
          </section>
        ))}
        <button type="button" className="btn btn-outline btn-sm" onClick={() => { setDirty(true); setSets((current) => [...current, { id: nextId.current++, name: '', tags: '' }]) }}><Plus size={16} />{t('postX.addSet')}</button>
        <label><span className="field-label">{t('postX.closingText')}</span><textarea rows={9} maxLength={4000} value={closingText} onChange={(event) => { setDirty(true); setClosingText(event.target.value) }} /></label>
        <div className="field-block">
          <span className="field-label">{t('postX.closingImages')}</span>
          <div className="post-x-photos">
            {images.map((image, index) => (
              <div key={image} className="post-x-photo on">
                <img src={image} alt={t('postX.photoLabel', { number: index + 1 })} />
                <button type="button" className="post-x-photo-remove" aria-label={`${t('postX.removeImage')} ${index + 1}`} onClick={() => { setDirty(true); setImages((current) => current.filter((_, item) => item !== index)) }}><X size={16} /></button>
              </div>
            ))}
          </div>
          {images.length < 4 && <label className="upload-image-button btn btn-outline btn-sm"><ImagePlus size={16} />{t('postX.addImage')}<input type="file" accept="image/*" onChange={(event) => { void addImage(event.target.files?.[0]); event.target.value = '' }} /></label>}
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <footer className="modal-actions"><button type="submit" className="btn btn-primary" disabled={saving}>{saving ? <LoaderCircle size={16} className="animate-spin" /> : <Check size={16} />}{t('postX.save')}</button></footer>
      </form>
    </ActionSheet>
  )
}

function Composer({ post, status, onThread, onEditTemplate }: { post: InstagramPost; status: SocialStatus; onThread: (thread: XThread | null) => void; onEditTemplate: () => void }) {
  const { t } = useTranslation()
  const errorText = useErrorText()
  const { template, x } = status
  const [caption, setCaption] = useState(post.caption)
  const [tags, setTags] = useState<string[]>(() => template.hashtagSets[suggestHashtagSet(post.caption, template.hashtagSets)]?.tags ?? [])
  const [newTag, setNewTag] = useState('')
  const [left, setLeft] = useState<Set<string>>(new Set())
  const [withClosing, setWithClosing] = useState(true)
  const [again, setAgain] = useState(false)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])

  const thread = again ? null : post.thread
  const images = post.images.filter((image) => !left.has(image.id))
  const text = [caption.trim(), tags.join(' ')].filter(Boolean).join('\n\n')
  const hasClosing = withClosing && Boolean(template.closingText || template.closingImages.length)
  const photoPosts = Math.max(1, Math.ceil(images.length / IMAGES_PER_POST))
  const total = photoPosts + (hasClosing ? 1 : 0)
  const choices = [...new Set([...template.hashtagSets.flatMap((set) => set.tags), ...tags])]
  const sameTags = (other: string[]) => other.length === tags.length && other.every((tag) => tags.includes(tag))

  /** Runs one small step at a time until the thread is live. Leaving the page pauses it; it can be continued later. */
  const run = async (retryUnsure = false) => {
    setWorking(true)
    setError('')
    try {
      let current = await stepThread(post.id, retryUnsure)
      onThread(current)
      while (mounted.current && !current.done && !current.parts.some((part) => part.unsure)) {
        current = await stepThread(post.id)
        onThread(current)
      }
    } catch (failure) {
      setError(errorText(failure))
      // Ask what is really on X, so a post without a clear answer is shown as such.
      if (failure instanceof PostToXError && ['x_failed', 'server'].includes(failure.code)) await findPostByLink(post.permalink).then((fresh) => onThread(fresh.thread)).catch(() => {})
    } finally {
      setWorking(false)
    }
  }
  /** Free way: the reviewed thread waits here until Claude posts it in the browser. */
  const queue = async () => {
    setWorking(true)
    setError('')
    try {
      onThread(await startThread({ instagramId: post.id, text, imageIds: images.map((image) => image.id), withClosing: hasClosing, again }))
      setAgain(false)
    } catch (failure) { setError(errorText(failure)) } finally { setWorking(false) }
  }
  const submit = async () => {
    const message = [again ? t('postX.confirmAgain') : '', t('postX.confirmText', { count: total, name: x.username })].filter(Boolean).join('\n')
    if (!await confirmDialog({ title: t('postX.confirmTitle'), message, confirmLabel: t('postX.submit', { count: total }), cancelLabel: t('postX.cancel') })) return
    setWorking(true)
    setError('')
    try {
      onThread(await startThread({ instagramId: post.id, text, imageIds: images.map((image) => image.id), withClosing: hasClosing, again }))
      setAgain(false)
    } catch (failure) {
      setError(errorText(failure))
      setWorking(false)
      return
    }
    await run()
  }
  const forget = async () => {
    const started = x.configured || post.thread?.parts.some((part) => part.unsure)
    if (started && !await confirmDialog({ title: t('postX.forget'), message: t('postX.forgetAsk'), confirmLabel: t('postX.forget'), cancelLabel: t('postX.cancel'), tone: 'danger' })) return
    setError('')
    try { await forgetThread(post.id); onThread(null) } catch (failure) { setError(errorText(failure)) }
  }
  const addTag = () => { setTags((current) => [...new Set([...current, ...parseHashtags(newTag)])]); setNewTag('') }

  if (thread && !x.configured && !thread.done) {
    const posting = thread.parts.some((part) => part.unsure)
    return (
      <section className="stock-section post-x-progress" aria-live="polite">
        <strong>{t(posting ? 'postX.queuePosting' : 'postX.queued', { count: thread.parts.length })}</strong>
        <p className="stock-hint">{t(posting ? 'postX.queuePostingHint' : 'postX.queuedHint')}</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="post-x-actions">
          <CopyCommand command={SKILL_COMMAND} />
          <button type="button" className="btn btn-ghost" onClick={() => void forget()}>{t('postX.unqueue')}</button>
        </div>
      </section>
    )
  }

  if (thread) {
    const posted = thread.parts.filter((part) => part.posted).length
    const steps = thread.parts.reduce((sum, part) => sum + part.images + 1, 0)
    const finished = thread.parts.reduce((sum, part) => sum + part.uploaded + (part.posted ? 1 : 0), 0)
    const unsure = thread.parts.findIndex((part) => part.unsure)
    return (
      <section className="stock-section post-x-progress" aria-live="polite">
        <strong>{thread.done ? t('postX.done') : working ? t('postX.working', { done: posted, total: thread.parts.length }) : t('postX.paused', { done: posted, total: thread.parts.length })}</strong>
        <progress value={finished} max={steps} aria-label={t('postX.title')} />
        {!working && unsure >= 0 && <p className="stock-hint">{t('postX.unsure', { number: unsure + 1 })}</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="post-x-actions">
          {thread.url && <a className="btn btn-outline" href={thread.url} target="_blank" rel="noreferrer"><ExternalLink size={16} />{t('postX.view')}</a>}
          {!working && unsure >= 0 && !thread.url && <a className="btn btn-outline" href={`https://x.com/${x.username}`} target="_blank" rel="noreferrer"><ExternalLink size={16} />{t('postX.openX')}</a>}
          {!working && !thread.done && <button type="button" className="btn btn-primary" onClick={() => void run(unsure >= 0)}><Send size={16} />{unsure >= 0 ? t('postX.notThere') : t('postX.resume')}</button>}
          {!working && !thread.done && <button type="button" className="btn btn-ghost" onClick={() => void forget()}>{t('postX.forget')}</button>}
          {thread.done && <button type="button" className="btn btn-ghost" onClick={() => setAgain(true)}>{t('postX.again')}</button>}
        </div>
      </section>
    )
  }

  return (
    <div className="order-form post-x-form">
      <label><span className="field-label">{t('postX.caption')}</span><textarea rows={8} value={caption} onChange={(event) => setCaption(event.target.value)} /></label>

      <div className="field-block" role="group" aria-label={t('postX.hashtags')}>
        <span className="field-label">{t('postX.hashtags')}</span>
        <div className="post-x-chips">
          {template.hashtagSets.map((set) => <button key={set.name} type="button" className="post-x-chip set" aria-pressed={sameTags(set.tags)} onClick={() => setTags(set.tags)}>{set.name}</button>)}
        </div>
        <div className="post-x-chips">
          {choices.map((tag) => <button key={tag} type="button" className="post-x-chip" aria-pressed={tags.includes(tag)} onClick={() => setTags((current) => current.includes(tag) ? current.filter((item) => item !== tag) : [...current, tag])}>{tag}</button>)}
        </div>
        <div className="post-x-row">
          <input value={newTag} aria-label={t('postX.addTag')} placeholder={t('postX.addTag')} onChange={(event) => setNewTag(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); addTag() } }} />
          <button type="button" className="btn btn-outline" disabled={!parseHashtags(newTag).length} onClick={addTag}>{t('postX.add')}</button>
        </div>
      </div>

      {post.images.length > 0 && <div className="field-block" role="group" aria-label={t('postX.choosePhotos', { count: images.length })}>
        <span className="field-label">{t('postX.choosePhotos', { count: images.length })}</span>
        <p className="stock-hint">{t('postX.photoHint')}</p>
        <div className="post-x-photos">
          {post.images.map((image, index) => {
            const position = images.indexOf(image)
            return (
              <button key={image.id} type="button" className={`post-x-photo${position >= 0 ? ' on' : ''}`} aria-pressed={position >= 0} aria-label={t(image.cover ? 'postX.videoLabel' : 'postX.photoLabel', { number: index + 1 })} onClick={() => setLeft((current) => { const next = new Set(current); if (!next.delete(image.id)) next.add(image.id); return next })}>
                <ProductImage src={image.cover ?? image.url} alt="" />
                {image.cover && <Play className="post-x-play" size={20} aria-hidden="true" />}
                {position >= 0 && <span className="post-x-photo-number">{Math.floor(position / IMAGES_PER_POST) + 1}</span>}
              </button>
            )
          })}
        </div>
      </div>}
      {post.skipped > 0 && <p className="stock-hint">{t('postX.skipped', { count: post.skipped })}</p>}

      <label className="check-row"><input type="checkbox" className="checkbox" checked={withClosing} onChange={(event) => setWithClosing(event.target.checked)} />{t('postX.closing')}</label>
      <button type="button" className="btn btn-outline btn-sm post-x-edit" onClick={onEditTemplate}><Pencil size={16} />{t('postX.editTemplate')}</button>

      <section className="field-block" aria-label={t('postX.preview')}>
        <span className="field-label">{t('postX.preview')}</span>
        <ol className="post-x-thread">
          {Array.from({ length: total }, (_, index) => {
            const isClosing = index === photoPosts
            const media: InstagramMedia[] = isClosing ? template.closingImages.map((url) => ({ id: url, url })) : images.slice(index * IMAGES_PER_POST, (index + 1) * IMAGES_PER_POST)
            const partText = isClosing ? template.closingText : index === 0 ? text : ''
            return (
              <li key={index}>
                <strong>{t('postX.part', { number: index + 1 })}</strong>
                {partText && <p>{withoutWrongMentions(partText)}</p>}
                {media.length > 0 && <div className="post-x-thread-photos">{media.map((item) => item.cover ? <video key={item.id} src={item.url} poster={item.cover} controls playsInline preload="none" aria-label={t('postX.videos', { count: 1 })} /> : <ProductImage key={item.id} src={item.url} alt="" />)}</div>}
              </li>
            )
          })}
        </ol>
      </section>

      {error && <p className="form-error" role="alert">{error}</p>}
      <button type="button" className="btn btn-primary post-x-submit" disabled={working || (x.configured && !x.connected) || (!text && !images.length)} onClick={() => void (x.configured ? submit() : queue())}>{working ? <LoaderCircle size={18} className="animate-spin" /> : <Send size={18} />}{t(x.configured ? 'postX.submit' : 'postX.queue', { count: total })}</button>
    </div>
  )
}

/** Copies one of the shop's Instagram posts to X as a thread. */
export default function PostToXPage() {
  const { t, i18n } = useTranslation()
  const errorText = useErrorText()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const countMedia = (media: InstagramMedia[]) => {
    const videos = media.filter((item) => item.cover).length
    return [media.length > videos || !videos ? t('postX.photos', { count: media.length - videos }) : '', videos ? t('postX.videos', { count: videos }) : ''].filter(Boolean).join(' · ')
  }
  const [connectResult] = useState(() => params.get('x'))
  const [status, setStatus] = useState<SocialStatus | null>(null)
  const [posts, setPosts] = useState<InstagramPost[] | null>(null)
  const [next, setNext] = useState('')
  const [selected, setSelected] = useState<InstagramPost | null>(null)
  const [link, setLink] = useState('')
  const [toFetch, setToFetch] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(connectResult === 'failed' ? t('postX.connectFailed') : '')
  const [editing, setEditing] = useState(false)

  const load = useCallback(async () => {
    try {
      const loaded = await getSocialStatus()
      setStatus(loaded)
      const page = await getInstagramPosts()
      setPosts(page.posts)
      setNext(page.next)
    } catch (failure) {
      setError(errorText(failure))
      setPosts([])
    }
  }, [errorText])
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- load once; a language change must not reload
  useEffect(() => { void load() }, [])
  useEffect(() => { if (params.has('x')) setParams({}, { replace: true }) }, [params, setParams])

  const attempt = async (work: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try { await work() } catch (failure) { setError(errorText(failure)) } finally { setBusy(false) }
  }
  const find = (event: FormEvent) => { event.preventDefault(); void attempt(async () => {
    setToFetch('')
    try { setSelected(await findPostByLink(link)); setLink('') } catch (failure) {
      if (!(failure instanceof PostToXError && failure.code === 'ig_not_saved')) throw failure
      setToFetch(link.trim())
    }
  }) }
  const disconnect = async () => {
    if (!await confirmDialog({ title: t('postX.disconnectAsk'), confirmLabel: t('postX.disconnect'), cancelLabel: t('postX.cancel'), tone: 'danger' })) return
    void attempt(async () => { await disconnectX(); setStatus(await getSocialStatus()) })
  }
  const remove = async (post: InstagramPost) => {
    if (!await confirmDialog({ title: t('postX.removeAsk'), message: t('postX.removeText'), confirmLabel: t('postX.remove'), cancelLabel: t('postX.cancel'), tone: 'danger' })) return
    void attempt(async () => { await removePost(post.id); setPosts((current) => current?.filter((item) => item.id !== post.id) ?? null) })
  }
  const updateThread = (id: string, thread: XThread | null) => {
    setSelected((current) => current?.id === id ? { ...current, thread } : current)
    setPosts((current) => current?.map((post) => post.id === id ? { ...post, thread } : post) ?? null)
  }

  return (
    <section className="app-screen post-x-screen" aria-label={t('postX.title')}>
      <ScreenHeader title={t('postX.title')} onBack={() => { if (selected) { setSelected(null); setError('') } else navigate('/admin/manage') }} backLabel={selected ? t('postX.back') : t('nav.backToManage')} />
      <div className="screen-surface">
        <div className="surface-scroll">
          {status?.x.configured && <div className="post-x-account">
            {status.x.connected ? <><span><Check size={16} aria-hidden="true" />{t('postX.connected', { name: status.x.username })}</span>{!selected && <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void disconnect()}>{t('postX.disconnect')}</button>}</>
                : <><span>{t('postX.connectHint')}</span><button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void attempt(async () => { window.location.assign(await connectX()) })}>{t('postX.connect')}</button></>}
          </div>}
          {error && <p className="form-error" role="alert">{error}</p>}

          {selected && status ? <Composer key={selected.id} post={selected} status={status} onThread={(thread) => updateThread(selected.id, thread)} onEditTemplate={() => setEditing(true)} /> : <>
            {status && <form className="order-form post-x-form" onSubmit={find}>
              <label><span className="field-label">{t('postX.linkLabel')}</span>
                <span className="post-x-row"><input type="url" inputMode="url" required value={link} placeholder="https://www.instagram.com/p/…" onChange={(event) => setLink(event.target.value)} /><button type="submit" className="btn btn-primary" disabled={busy}>{t('postX.find')}</button></span>
              </label>
            </form>}
            {toFetch && <section className="stock-section post-x-progress" aria-live="polite">
              <strong>{t('postX.notSaved')}</strong>
              <p className="stock-hint">{t('postX.notSavedHint')}</p>
              <div className="post-x-actions">
                <CopyCommand key={toFetch} command={`${SKILL_COMMAND} ${toFetch}`} />
                <button type="button" className="btn btn-outline" disabled={busy} onClick={() => void attempt(async () => { setSelected(await findPostByLink(toFetch)); setToFetch(''); setLink('') })}>{t('postX.openSaved')}</button>
              </div>
            </section>}
            {posts === null ? <div className="post-x-grid" role="status" aria-label={t('postX.loading')}>{Array.from({ length: 6 }, (_, index) => <SkeletonLine key={index} className="post-x-skeleton" />)}</div>
              : posts.length > 0 ? <>
                <h2 className="post-x-heading">{t(status?.instagram.configured ? 'postX.recent' : 'postX.saved')}</h2>
                <ul className="post-x-grid">
                  {posts.map((post) => (
                    <li key={post.id}>
                      <button type="button" className="post-x-card" onClick={() => { setSelected(post); setError('') }}>
                        <ProductImage src={post.thumbnail} alt="" />
                        {post.thread && <span className={`post-x-badge${post.thread.done ? ' done' : ''}`}>{t(post.thread.done ? 'postX.posted' : status?.x.configured ? 'postX.unfinished' : 'postX.waiting')}</span>}
                        <span className="post-x-card-text"><strong>{post.caption || t('postX.noCaption')}</strong><small>{new Date(post.timestamp).toLocaleDateString(i18n.language, { day: 'numeric', month: 'short' })} · {countMedia(post.images)}</small></span>
                      </button>
                      {!status?.instagram.configured && <button type="button" className="post-x-remove" disabled={busy} aria-label={`${t('postX.remove')}: ${post.caption.slice(0, 40) || t('postX.noCaption')}`} onClick={() => void remove(post)}><Trash2 size={18} aria-hidden="true" /></button>}
                    </li>
                  ))}
                </ul>
                {next && <button type="button" className="btn btn-outline" disabled={busy} onClick={() => void attempt(async () => { const page = await getInstagramPosts(next); setPosts((current) => [...current ?? [], ...page.posts]); setNext(page.next) })}>{t('postX.more')}</button>}
              </> : error ? <button type="button" className="btn btn-outline" onClick={() => { setError(''); setPosts(null); void load() }}>{t('postX.retry')}</button>
                : status && !toFetch && <p className="stock-hint">{t(status.instagram.configured ? 'postX.empty' : 'postX.emptySaved')}</p>}
          </>}
        </div>
      </div>
      <BottomNavigation />
      {editing && status && <TemplateSheet template={status.template} onClose={() => setEditing(false)} onSaved={(template) => { setStatus({ ...status, template }); setEditing(false) }} />}
    </section>
  )
}
