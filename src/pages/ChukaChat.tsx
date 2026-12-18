import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import type { User } from 'firebase/auth'
import QRCode from 'qrcode'
import { ArrowLeft, Check, LoaderCircle, LockKeyhole, MessageCircle, QrCode, RefreshCw, Send, Share2, ShieldCheck, UserPlus, Users, X } from 'lucide-react'
import { loadChatFriends, loadChatMessages, loadChatProfile, loadIncomingChatRequests, lookupChatInvite, markChatMessagesRead, openChatConversation, replyChatFriendRequest, saveChatProfile, sendChatFriendRequest, sendChatMessage, signedChatAvatar, uploadChatAvatar, type ChatContact, type ChatMessage, type ChatProfile, type ChatRequest } from '../lib/chukaChat'
import { syncProfile } from '../lib/profile'
import { supabase } from '../lib/supabase'
import './ChukaChat.css'

const BASE = import.meta.env.BASE_URL
type Props = { user: User | null; route: string; onSignIn: () => void; onBack: () => void }
type Notice = { kind: 'ok' | 'error'; text: string } | null

function inviteToken(route: string) {
  return route.match(/^#\/chat\/add\/([0-9a-f-]{36})/i)?.[1] ?? null
}

export default function ChukaChat({ user, route, onSignIn, onBack }: Props) {
  const [splash, setSplash] = useState(true)
  const [profile, setProfile] = useState<ChatProfile | null>(null)
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null)
  const [friends, setFriends] = useState<ChatContact[]>([])
  const [selectedFriendId, setSelectedFriendId] = useState<string | null>(null)
  const [requests, setRequests] = useState<ChatRequest[]>([])
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [messageDraft, setMessageDraft] = useState('')
  const [messageLoading, setMessageLoading] = useState(false)
  const [messageSending, setMessageSending] = useState(false)
  const [qr, setQr] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [answering, setAnswering] = useState('')
  const [username, setUsername] = useState('')
  const [avatarFile, setAvatarFile] = useState<File | null>(null)
  const [avatarPreview, setAvatarPreview] = useState('')
  const [notice, setNotice] = useState<Notice>(null)
  const [inviteProfile, setInviteProfile] = useState<{ user_id: string; username: string } | null>(null)
  const [inviteLoading, setInviteLoading] = useState(false)
  const [inviteSent, setInviteSent] = useState(false)
  const [inviteBusy, setInviteBusy] = useState(false)
  const friendRefs = useRef<Record<string, HTMLButtonElement | null>>({})
  const messageListRef = useRef<HTMLDivElement>(null)

  const token = useMemo(() => inviteToken(route), [route])
  const selectedIndex = friends.findIndex((friend) => friend.user_id === selectedFriendId)
  const activeFriend = selectedIndex >= 0 ? friends[selectedIndex] : null
  const inviteUrl = useMemo(() => profile?.invite_token ? `${window.location.origin}${window.location.pathname}#/chat/add/${profile.invite_token}` : '', [profile])

  const refreshSocial = useCallback(async (userId: string) => {
    const [friendList, pending] = await Promise.all([loadChatFriends(userId), loadIncomingChatRequests(userId)])
    setFriends(friendList)
    setSelectedFriendId((current) => friendList.some((friend) => friend.user_id === current) ? current : friendList[0]?.user_id ?? null)
    setRequests(pending)
  }, [])

  const load = useCallback(async () => {
    if (!user) { setProfile(null); setLoading(false); return }
    setLoading(true)
    try {
      const data = await loadChatProfile(user.uid)
      setProfile(data)
      if (data) {
        setAvatarUrl(await signedChatAvatar(data.avatar_path))
        await refreshSocial(user.uid)
      }
    } catch (error) {
      setNotice({ kind: 'error', text: error instanceof Error ? error.message : 'Could not open your private Chuka Chat profile.' })
    } finally { setLoading(false) }
  }, [user, refreshSocial])

  useEffect(() => {
    const timer = window.setTimeout(() => setSplash(false), 1350)
    return () => window.clearTimeout(timer)
  }, [])
  useEffect(() => { void load() }, [load])
  useEffect(() => {
    if (!avatarFile) { setAvatarPreview(''); return }
    const url = URL.createObjectURL(avatarFile)
    setAvatarPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [avatarFile])
  useEffect(() => {
    if (!profile?.invite_token) { setQr(''); return }
    void QRCode.toDataURL(inviteUrl, { width: 260, margin: 1, errorCorrectionLevel: 'M', color: { dark: '#173d2b', light: '#ffffff' } })
      .then(setQr).catch(() => setQr(''))
  }, [profile, inviteUrl])
  useEffect(() => {
    setInviteProfile(null); setInviteSent(false)
    if (!token || !user || !profile) { setInviteLoading(false); return }
    let live = true
    setInviteLoading(true)
    lookupChatInvite(token).then((data) => { if (live) setInviteProfile(data) }).catch((error) => { if (live) setNotice({ kind: 'error', text: error instanceof Error ? error.message : 'Could not open this invite.' }) }).finally(() => { if (live) setInviteLoading(false) })
    return () => { live = false }
  }, [token, user, profile])
  useEffect(() => {
    if (!activeFriend || !user) { setConversationId(null); setMessages([]); return }
    let live = true
    setConversationId(null); setMessages([]); setMessageLoading(true)
    openChatConversation(activeFriend.user_id)
      .then(async (id) => {
        if (!live) return
        setConversationId(id)
        const items = await loadChatMessages(id)
        if (live) { setMessages(items); void markChatMessagesRead(id).catch(() => {}) }
      })
      .catch((error) => { if (live) setNotice({ kind: 'error', text: error instanceof Error ? error.message : 'Could not open this private conversation.' }) })
      .finally(() => { if (live) setMessageLoading(false) })
    return () => { live = false }
  }, [activeFriend?.user_id, user?.uid])
  useEffect(() => {
    if (!conversationId || !supabase) return
    const channel = supabase.channel(`chuka-chat:${conversationId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chuka_chat_messages', filter: `conversation_id=eq.${conversationId}` }, (payload) => {
        const message = payload.new as ChatMessage
        setMessages((current) => [...current.filter((item) => item.id !== message.id), message].sort((a, b) => a.created_at.localeCompare(b.created_at)))
        if (message.sender_id !== user?.uid) void markChatMessagesRead(conversationId).catch(() => {})
      }).subscribe()
    const refreshTimer = window.setInterval(() => { void loadChatMessages(conversationId).then((items) => { setMessages(items); void markChatMessagesRead(conversationId).catch(() => {}) }).catch(() => {}) }, 8000)
    return () => { window.clearInterval(refreshTimer); void supabase?.removeChannel(channel) }
  }, [conversationId, user?.uid])
  useEffect(() => {
    if (selectedFriendId) friendRefs.current[selectedFriendId]?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' })
  }, [selectedFriendId])
  useEffect(() => { messageListRef.current?.scrollTo({ top: messageListRef.current.scrollHeight, behavior: 'smooth' }) }, [messages])

  async function createProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!user || !avatarFile) return setNotice({ kind: 'error', text: 'Choose a profile image to finish your private chat profile.' })
    const name = username.trim().toLowerCase()
    if (!/^[a-z0-9._]{3,24}$/.test(name)) return setNotice({ kind: 'error', text: 'Use 3–24 characters: lowercase letters, numbers, dots, or underscores.' })
    if (avatarFile.size > 5 * 1024 * 1024) return setNotice({ kind: 'error', text: 'Choose a profile image under 5 MB.' })
    setSaving(true); setNotice(null)
    try {
      const synced = await syncProfile(user)
      if (!synced.ok) throw new Error(synced.error ?? 'Could not prepare your Chuka Comrades account.')
      const path = await uploadChatAvatar(user.uid, avatarFile)
      const saved = await saveChatProfile(user.uid, name, path)
      setProfile(saved); setAvatarUrl(await signedChatAvatar(path)); setAvatarFile(null)
      await refreshSocial(user.uid)
      setNotice({ kind: 'ok', text: 'Your private Chuka Chat profile is ready.' })
    } catch (error) {
      setNotice({ kind: 'error', text: error instanceof Error ? error.message : 'Could not create your profile. Please try again.' })
    } finally { setSaving(false) }
  }

  async function answerRequest(requestId: string, accept: boolean) {
    setAnswering(requestId); setNotice(null)
    try {
      await replyChatFriendRequest(requestId, accept)
      if (user) await refreshSocial(user.uid)
      setNotice({ kind: 'ok', text: accept ? 'Friend added to your private list.' : 'Request declined.' })
    } catch (error) { setNotice({ kind: 'error', text: error instanceof Error ? error.message : 'Could not update this request.' }) }
    finally { setAnswering('') }
  }

  async function addInviteFriend() {
    if (!token) return
    setInviteBusy(true); setNotice(null)
    try { await sendChatFriendRequest(token); setInviteSent(true); setNotice({ kind: 'ok', text: 'Friend request sent. They can accept it from their Chuka Chat.' }) }
    catch (error) { setNotice({ kind: 'error', text: error instanceof Error ? error.message : 'Could not send the friend request.' }) }
    finally { setInviteBusy(false) }
  }

  async function shareInvite() {
    if (!inviteUrl) return
    try {
      if (navigator.share) await navigator.share({ title: 'Add me on Chuka Chat', text: `My private Chuka Chat invite: @${profile?.username}`, url: inviteUrl })
      else { await navigator.clipboard.writeText(inviteUrl); setNotice({ kind: 'ok', text: 'Your private invite link was copied.' }) }
    } catch { /* User dismissed the native share panel. */ }
  }

  async function submitMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const body = messageDraft.trim()
    if (!body || !conversationId) return
    if (body.length > 2000) return setNotice({ kind: 'error', text: 'Keep messages to 2,000 characters or fewer.' })
    setMessageSending(true)
    try {
      await sendChatMessage(conversationId, body)
      setMessageDraft('')
      setMessages(await loadChatMessages(conversationId))
    } catch (error) { setNotice({ kind: 'error', text: error instanceof Error ? error.message : 'Could not send your message.' }) }
    finally { setMessageSending(false) }
  }

  function handleMessageKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit() }
  }

  if (splash) return <div className="chat-splash"><img src={`${BASE}chuka-chat.jpeg`} alt="Chuka Chat logo" /><strong>Chuka Chat</strong><small>Private conversations for comrades</small></div>

  return <main className="chat-page">
    <header className="chat-topbar">
      <button className="chat-back" onClick={onBack}><ArrowLeft size={17} /> Chuka Comrades</button>
      <a className="chat-brand" href="#/chat"><img src={`${BASE}chuka-chat.jpeg`} alt="" /><span><strong>Chuka Chat</strong><small>Private by design</small></span></a>
      <span className="chat-lock"><LockKeyhole size={14} /> Private</span>
    </header>

    {notice && <p className={`chat-notice ${notice.kind}`} role="status">{notice.kind === 'ok' ? <Check size={15} /> : <X size={15} />}{notice.text}</p>}
    {!user ? <section className="chat-signin"><img src={`${BASE}chuka-chat.jpeg`} alt="Chuka Chat" /><h1>Your private campus chats</h1><p>Sign in with your Chuka Comrades account. Your Chat password is the same secure account password.</p><button className="chat-primary" onClick={onSignIn}>Continue with Google</button><button className="chat-text-button" onClick={onBack}>Use another sign-in method</button></section>
      : loading ? <div className="chat-loading"><LoaderCircle className="chat-spin" size={24} /> Loading your private space…</div>
      : !profile ? <section className="chat-setup">
        <div className="chat-setup-brand"><img src={`${BASE}chuka-chat.jpeg`} alt="" /><span><small>FIRST TIME HERE?</small><h1>Set up your private profile</h1><p>Choose a username and profile image. Other students can find you only through an invite you share.</p></span></div>
        <form onSubmit={(event) => void createProfile(event)}>
          <label className="chat-avatar-picker">
            {avatarPreview ? <img src={avatarPreview} alt="Profile preview" /> : <span><UserPlus size={24} /><small>Add your profile image</small></span>}
            <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setAvatarFile(event.target.files?.[0] ?? null)} aria-label="Choose your profile image" />
          </label>
          <label className="chat-field">Username<span>@</span><input value={username} onChange={(event) => setUsername(event.target.value.toLowerCase().replace(/[^a-z0-9._]/g, '').slice(0, 24))} placeholder="e.g. njeri.m" autoComplete="username" minLength={3} maxLength={24} required /></label>
          <p className="chat-privacy-copy"><ShieldCheck size={15} /> Your real name, registration number, email and phone number stay private. Your username and image are shared only with people you invite or accept.</p>
          <button className="chat-primary" type="submit" disabled={saving || !avatarFile}>{saving ? 'Setting up…' : 'Create my Chat profile'}</button>
        </form>
      </section>
      : token ? inviteLoading ? <section className="chat-invite-page"><LoaderCircle className="chat-spin" size={24} /><p>Opening this private invite…</p></section>
      : !inviteProfile ? <section className="chat-invite-page chat-invite-error"><span className="chat-invite-lock"><LockKeyhole size={18} /></span><h2>Invite not available</h2><p>This QR invite may be invalid. Ask your friend to share a new one.</p></section>
      : inviteProfile.user_id === user.uid ? <section className="chat-invite-page"><span className="chat-invite-lock"><LockKeyhole size={18} /></span><h1>This is your invite</h1><p>Open your Chuka Chat profile and share the QR code with a friend.</p><button className="chat-primary" onClick={() => { window.location.hash = '#/chat' }}>View my QR code</button></section>
      : <section className="chat-invite-page">
        <span className="chat-invite-lock"><LockKeyhole size={18} /></span><small>PRIVATE INVITE</small><h1>@{inviteProfile.username}</h1><p>This student invited you to connect on Chuka Chat. Your details stay private unless you accept each other.</p>
        <button className="chat-primary" onClick={() => void addInviteFriend()} disabled={inviteBusy || inviteSent}>{inviteSent ? <><Check size={16} /> Request sent</> : inviteBusy ? 'Sending…' : <><UserPlus size={16} /> Send friend request</>}</button>
        <button className="chat-text-button" onClick={onBack}>Back to Chuka Comrades</button>
      </section>
      : <>
        <section className="chat-profile-center">
          <div className="chat-avatar-ring"><img src={avatarUrl || `${BASE}chuka-chat.jpeg`} alt="Your private profile" /></div>
          <span className="chat-online-dot" aria-label="Available on Chuka Chat" />
          <h1>@{profile.username}</h1>
          <p>Your private Chuka Chat profile</p>
          <span className="chat-profile-private"><LockKeyhole size={12} /> Only your username and image are shared with accepted friends</span>
        </section>

        <section className="chat-qr-card">
          <div><span className="chat-section-kicker">YOUR PRIVATE INVITE</span><h2>Let friends scan to connect</h2><p>Your QR code contains a private invite token. It does not reveal your email, phone, or registration number.</p><button className="chat-share-button" onClick={() => void shareInvite()}><Share2 size={15} /> Share invite</button></div>
          <div className="chat-qr-image">{qr ? <img src={qr} alt="Private Chuka Chat friend invite QR code" /> : <QrCode size={36} />}</div>
        </section>

        <section className="chat-social-section">
          <div className="chat-list-heading"><div><span className="chat-section-kicker">YOUR PEOPLE</span><h2>Friend requests {requests.length > 0 && <b>{requests.length}</b>}</h2></div><Users size={21} /></div>
          {requests.length === 0 ? <p className="chat-list-empty">No new requests. Your friends appear here after they scan your invite and you accept.</p> : <div className="chat-people-list">{requests.map((request) => <article className="chat-person-row request" key={request.request_id}><ChatAvatar contact={request} /><span className="chat-person-copy"><strong>@{request.username}</strong><small>Wants to connect with you</small></span><button className="chat-accept" onClick={() => void answerRequest(request.request_id, true)} disabled={answering === request.request_id}>{answering === request.request_id ? '…' : 'Accept'}</button><button className="chat-decline" aria-label={`Decline @${request.username}`} onClick={() => void answerRequest(request.request_id, false)} disabled={answering === request.request_id}><X size={15} /></button></article>)}</div>}
        </section>

        <section className="chat-social-section chat-friends-section">
          <div className="chat-list-heading"><div><span className="chat-section-kicker">YOUR PRIVATE CONVERSATIONS</span><h2>Friends {friends.length > 0 && <b>{friends.length}</b>}</h2></div><button className="chat-refresh" type="button" onClick={() => user && void refreshSocial(user.uid).catch((error) => setNotice({ kind: 'error', text: error instanceof Error ? error.message : 'Could not refresh your friends.' }))} aria-label="Refresh friends"><RefreshCw size={16} /></button></div>
          {friends.length === 0 ? <div className="chat-empty-friends"><span><Users size={21} /></span><div><strong>No friends connected yet</strong><p>Friends appear here after they scan your invite, send a request, and you accept it.</p><button className="chat-share-button" onClick={() => void shareInvite()}><Share2 size={14} /> Share my invite</button></div></div> : <>
            <div className="chat-friend-carousel" role="list" aria-label="Choose a friend">
              {friends.map((friend, index) => {
                const distance = Math.min(3, Math.abs(index - selectedIndex))
                const active = friend.user_id === selectedFriendId
                return <button type="button" role="listitem" ref={(node) => { friendRefs.current[friend.user_id] = node }} className={`chat-orbit distance-${distance}${active ? ' active' : ''}`} key={friend.user_id} onClick={() => setSelectedFriendId(friend.user_id)} aria-pressed={active} aria-label={`Chat with @${friend.username}`}>
                  <span className="chat-orbit-avatar">{friend.avatar_url ? <img src={friend.avatar_url} alt="" /> : <b>{friend.username.slice(0, 1).toUpperCase()}</b>}{active && <i />}</span>
                  <span className="chat-orbit-name">@{friend.username}</span>
                </button>
              })}
            </div>
            {activeFriend && <section className="chat-conversation" aria-label={`Chat with ${activeFriend.username}`}>
              <header className="chat-conversation-head"><span className="chat-active-avatar"><ChatAvatar contact={activeFriend} /></span><span><strong>@{activeFriend.username}</strong><small>Private chat · Only you and this friend</small></span><LockKeyhole size={15} /></header>
              <div className="chat-message-list" ref={messageListRef} aria-live="polite">
                {messageLoading ? <div className="chat-message-status"><LoaderCircle className="chat-spin" size={20} /> Opening your conversation…</div>
                  : messages.length === 0 ? <div className="chat-message-status"><MessageCircle size={21} /><strong>Start your conversation</strong><small>Say hello to @{activeFriend.username}.</small></div>
                  : messages.map((message) => <article key={message.id} className={`chat-message-row${message.sender_id === user?.uid ? ' own' : ''}`}><div className="chat-message-bubble"><p>{message.body}</p><small>{formatChatTime(message.created_at)}{message.sender_id === user?.uid && message.read_at ? ' · Read' : ''}</small></div></article>)}
              </div>
              <form className="chat-composer" onSubmit={(event) => void submitMessage(event)}>
                <textarea value={messageDraft} onChange={(event) => setMessageDraft(event.target.value)} onKeyDown={handleMessageKey} maxLength={2000} rows={1} placeholder={`Message @${activeFriend.username}…`} aria-label="Write a private message" disabled={!conversationId || messageLoading} />
                <button type="submit" disabled={messageSending || messageLoading || !conversationId || !messageDraft.trim()} aria-label="Send message">{messageSending ? <LoaderCircle className="chat-spin" size={17} /> : <Send size={17} />}</button>
              </form>
              <small className="chat-enter-hint">Enter to send · Shift + Enter for a new line</small>
            </section>}
          </>}
        </section>
      </>}
    <footer className="chat-footer"><LockKeyhole size={13} /> No public directory. You connect by invite and approve each friend.</footer>
  </main>
}

function ChatAvatar({ contact }: { contact: { username: string; avatar_url: string | null } }) {
  return <span className="chat-person-avatar">{contact.avatar_url ? <img src={contact.avatar_url} alt="" /> : <span>{contact.username.slice(0, 1).toUpperCase()}</span>}</span>
}

function formatChatTime(value: string) {
  return new Intl.DateTimeFormat('en-KE', { hour: 'numeric', minute: '2-digit' }).format(new Date(value))
}
