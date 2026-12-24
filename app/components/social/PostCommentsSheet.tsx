"use client";

import NextImage from 'next/image';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { addPostComment, listenPostComments, listenPostCommentLikes, togglePostCommentLike, editOwnPostComment, deleteOwnPostComment, reportPostComment, setPostCommentAuthorSelection } from '@/app/lib/postsService';
import type { PostComment } from '@/app/lib/socialTypes';
import styles from './social.module.css';
import { useAppConfirm } from '@/context/AppConfirmContext';

interface PostCommentsSheetProps {
  open: boolean;
  postId: string | null;
  postTitle?: string;
  postOwnerId?: string;
  onClose: () => void;
  currentUserId: string;
  currentUserName: string;
  currentUserAvatar?: string;
}

function formatCommentAge(timestamp: number) {
  const value = timestamp < 1_000_000_000_000 ? timestamp * 1000 : timestamp;
  const elapsed = Math.max(0, Date.now() - value);
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 1) return 'indi';
  if (minutes < 60) return `${minutes}dəq`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}s`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}g`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}ay`;
  return `${Math.floor(days / 365)}il`;
}

export default function PostCommentsSheet(props: PostCommentsSheetProps) {
  if (!props.open || !props.postId) return null;
  return <CommentSheetContent key={JSON.stringify([props.postId, props.currentUserId])} {...props} />;
}

function CommentSheetContent(props: PostCommentsSheetProps) {
  const { open, postId, postOwnerId, onClose, currentUserId, currentUserName, currentUserAvatar } = props;
  const confirmAction = useAppConfirm();
  const [comments, setComments] = useState<PostComment[]>([]);
  const [activeTab, setActiveTab] = useState<'top' | 'new' | 'author'>('top');
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<PostComment | null>(null);
  const [editingComment, setEditingComment] = useState<PostComment | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [likes, setLikes] = useState<Record<string, { count: number; liked: boolean }>>({});
  const [likeBusy, setLikeBusy] = useState<string | null>(null);
  const [activeCommentMenu, setActiveCommentMenu] = useState<string | null>(null);
  const [expandedReplyThreads, setExpandedReplyThreads] = useState<Record<string, boolean>>({});
  const commentHoldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const commentInputRef = useRef<HTMLInputElement | null>(null);
  const likeActionAtRef = useRef<Record<string, number>>({});
  const pendingCommentLikesRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!open || !postId) return;
    return listenPostComments(postId, setComments, setError);
  }, [open, postId]);


  useEffect(() => {
    if (replyTo || editingComment) {
      commentInputRef.current?.focus();
      commentInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [replyTo, editingComment]);

  useEffect(() => {
    if (!open || !postId) return;
    return listenPostCommentLikes(postId, currentUserId, (serverLikes) => {
      setLikes((previous) => {
        const merged = { ...serverLikes };
        // Ignore a stale poll that began before a just-completed tap.
        Object.entries(previous).forEach(([commentId, state]) => {
          if (Date.now() - (likeActionAtRef.current[commentId] || 0) < 10000) {
            merged[commentId] = state;
          }
        });
        return merged;
      });
    });
  }, [open, postId, currentUserId]);

  const roots = useMemo(() => {
    const rootComments = comments.filter((comment) => !comment.parentCommentId);
    if (activeTab === 'author') return rootComments.filter((comment) => comment.authorSelected);
    return [...rootComments].sort((a, b) => activeTab === 'top'
      ? (likes[b.id]?.count || 0) - (likes[a.id]?.count || 0) || b.createdAt - a.createdAt
      : b.createdAt - a.createdAt);
  }, [comments, likes, activeTab]);
  const repliesByParent = useMemo(() => {
    const grouped: Record<string, PostComment[]> = {};
    comments.filter((comment) => comment.parentCommentId).forEach((comment) => {
      const parentId = comment.parentCommentId!;
      if (!grouped[parentId]) grouped[parentId] = [];
      grouped[parentId].push(comment);
    });
    Object.values(grouped).forEach((items) => items.sort((a, b) => a.createdAt - b.createdAt));
    return grouped;
  }, [comments]);

  if (!open || !postId) return null;

  const clearCommentHoldTimer = () => {
    if (commentHoldTimerRef.current) { clearTimeout(commentHoldTimerRef.current); commentHoldTimerRef.current = null; }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (loading) return;
    if (!postId) {
      setError('Bu paylaşımın identifikatoru tapılmadı. Şərhləri bağlayıb yenidən açın.');
      return;
    }
    if (!trimmed) {
      setError(replyTo ? 'Cavab mətnini yazın.' : 'Şərh mətnini yazın.');
      return;
    }
    if (!currentUserId || currentUserId === 'anonim_user_id' || currentUserId === 'guest') {
      alert('Şərh yazmaq üçün profil qeydiyyatı tələb olunur.');
      return;
    }
    setLoading(true); setError('');
    try {
      if (editingComment) {
        await editOwnPostComment(editingComment.id, currentUserId, trimmed);
        setEditingComment(null);
      } else {
        await addPostComment(postId, { id: currentUserId, name: currentUserName, avatar: currentUserAvatar }, trimmed, replyTo?.id);
        setReplyTo(null);
      }
      setText('');
    } catch (err) {
      console.error(err);
      const message = err instanceof Error ? err.message : 'Şərh göndərilmədi.';
      setError(message.includes('permission') || message.includes('insufficient')
        ? 'Şərh göndərmək üçün hesab icazəsi təsdiqlənmədi. Hesabdan çıxıb yenidən daxil olun.'
        : message);
    } finally { setLoading(false); }
  };

  const renderComment = (comment: PostComment, depth = 0): React.ReactNode => {
    const stats = likes[comment.id] || { count: 0, liked: false };
    // Cavabların da öz cavabları ola bilər: bütün səviyyələri göstər.
    const childComments = repliesByParent[comment.id] || [];
    const repliesExpanded = Boolean(expandedReplyThreads[comment.id]);
    const replyIndent = Math.min(depth, 2) * 18;
    return (
      <div key={comment.id} className={childComments.length ? styles.commentThreadHasReplies : styles.commentThread}>
        <div className={styles.commentItem + (comment.authorSelected ? ' ' + styles.commentAuthorSelected : '')} style={depth > 0 ? { marginLeft: replyIndent, width: `calc(100% - ${replyIndent}px)`, boxSizing: 'border-box', paddingLeft: 9 } : undefined}
          onPointerDown={(event) => {
            if ((event.target as HTMLElement).closest('button, a, input')) return;
            if (event.pointerType === 'mouse' && event.button !== 0) return;
            clearCommentHoldTimer();
            commentHoldTimerRef.current = setTimeout(() => setActiveCommentMenu(comment.id), 520);
          }}
          onPointerUp={clearCommentHoldTimer}
          onPointerCancel={clearCommentHoldTimer}
          onPointerLeave={clearCommentHoldTimer}
          onContextMenu={(event) => { event.preventDefault(); clearCommentHoldTimer(); setActiveCommentMenu(comment.id); }}>
          {comment.userAvatar ? (
            <>
              <NextImage unoptimized width={36} height={36} src={comment.userAvatar} alt="" className={styles.commentAvatar}
                onError={(event) => {
                  event.currentTarget.style.display = 'none';
                  const fallback = event.currentTarget.nextElementSibling as HTMLElement | null;
                  if (fallback) fallback.style.display = 'grid';
                }} />
              <div className={styles.commentAvatarFallback} style={{ display: 'none' }}>{comment.userName.charAt(0)}</div>
            </>
          ) : <div className={styles.commentAvatarFallback}>{comment.userName.charAt(0)}</div>}
          <div className={styles.commentBody}>
            <div className={styles.commentMeta}>
              <Link className={styles.commentAuthor} href={`/profile?user=${encodeURIComponent(comment.userId)}`}>{comment.userName}</Link>
              <span className={styles.commentAge}>{formatCommentAge(comment.createdAt)}</span>
              {comment.authorSelected && <span className={styles.commentAuthorChoiceBadge}>Müəllif seçimi</span>}
            </div>
            {editingComment?.id === comment.id ? (
              <form className={styles.commentComposerRow} onSubmit={handleSubmit}>
                <input ref={commentInputRef} type="text" value={text} onChange={(e) => setText(e.target.value.slice(0, 500))} className={styles.commentInput} maxLength={500} disabled={loading} aria-label="Şərhi redaktə et" />
                <button type="submit" className={styles.commentSubmit} aria-label="Yadda saxla" title="Yadda saxla" disabled={loading || !text.trim()}>{loading ? '…' : '➤'}</button>
              </form>
            ) : <div className={styles.commentText}>{comment.text}</div>}
            <div className={styles.commentActions}>
              <button
                type="button"
                className={styles.commentLikeButton + (stats.liked ? ' ' + styles.commentLiked : '')}
                disabled={likeBusy === comment.id}
                onClick={async () => {
                  if (!currentUserId || currentUserId === 'anonim_user_id' || currentUserId === 'guest') { alert('Bəyənmək üçün qeydiyyatdan keçin.'); return; }
                  if (pendingCommentLikesRef.current.has(comment.id)) return;
                  pendingCommentLikesRef.current.add(comment.id);
                  setLikeBusy(comment.id);
                  likeActionAtRef.current[comment.id] = Date.now();
                  try {
                    const confirmed = await togglePostCommentLike(comment, currentUserId);
                    likeActionAtRef.current[comment.id] = Date.now();
                    setLikes((prev) => ({ ...prev, [comment.id]: { count: confirmed.count, liked: confirmed.liked } }));
                    // Paylaşım müəllifi öz paylaşımındakı şərhi bəyənəndə onu avtomatik müəllif seçimi et.
                    if (confirmed.liked && postOwnerId && currentUserId === postOwnerId && comment.userId !== currentUserId && !comment.authorSelected) {
                      try {
                        await setPostCommentAuthorSelection(comment.id, currentUserId, true);
                        setComments((previous) => previous.map((item) => item.id === comment.id ? { ...item, authorSelected: true } : item));
                      } catch (selectionError) {
                        console.error('Müəllif seçimi yenilənmədi:', selectionError);
                        setError(selectionError instanceof Error ? selectionError.message : 'Şərh müəllif seçiminə əlavə edilmədi.');
                      }
                    }
                  } catch (err) {
                    delete likeActionAtRef.current[comment.id];
                    console.error('Şərh bəyənmə xətası:', err);
                    setError(err instanceof Error ? err.message : 'Şərhi bəyənmək alınmadı. Hesab icazəsini yoxlayın.');
                  } finally { pendingCommentLikesRef.current.delete(comment.id); setLikeBusy((active) => active === comment.id ? null : active); }
                }}
              >
                <svg className={styles.commentLikeIcon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                  <defs>
                    <linearGradient id={`commentLikeGradient-${comment.id}`} x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="#36A9FF" />
                      <stop offset="100%" stopColor="#78D0FF" />
                    </linearGradient>
                  </defs>
                  <path
                    d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78Z"
                    fill={stats.liked ? `url(#commentLikeGradient-${comment.id})` : "none"}
                    stroke={stats.liked ? `url(#commentLikeGradient-${comment.id})` : "currentColor"}
                  />
                </svg>
                
                {stats.count > 0 && <span className={styles.commentLikeCount}>{stats.count}</span>}
              </button>
              <button type="button" className={styles.commentReplyButton} onClick={() => { setActiveCommentMenu(null); setEditingComment(null); setReplyTo(comment); setText(`@${comment.userName} `); setError(''); }} aria-label="Cavabla cavab yaz">Cavabla</button>
            </div>
            {activeCommentMenu === comment.id && (
              <div className={styles.commentContextMenu} role="menu" aria-label="Şərh seçimləri">
                {comment.userId === currentUserId ? <>
                  <button type="button" role="menuitem" onClick={() => { setActiveCommentMenu(null); setReplyTo(null); setText(comment.text); setError(''); setEditingComment(comment); }}>Redaktə et</button>
                  <button type="button" role="menuitem" className={styles.commentContextDanger} onClick={async () => { setActiveCommentMenu(null); if (!(await confirmAction('Bu şərhi silmək istəyirsiniz?', { danger: true, confirmLabel: 'Sil' }))) return; try { await deleteOwnPostComment(comment.id, currentUserId); } catch (err) { setError(err instanceof Error ? err.message : 'Şərh silinmədi.'); } }}>Sil</button>
                </> : <button type="button" role="menuitem" onClick={async () => { setActiveCommentMenu(null); const reason = window.prompt('Şikayət səbəbini yazın:'); if (!reason?.trim()) return; try { await reportPostComment(comment.id, currentUserId, reason); alert('Şikayət göndərildi.'); } catch (err) { setError(err instanceof Error ? err.message : 'Şikayət göndərilmədi.'); } }}>Şikayət et</button>}
              </div>
            )}
          </div>
        </div>
        {childComments.length > 0 && (
          <button
            type="button"
            className={styles.commentRepliesToggle}
            aria-expanded={repliesExpanded}
            onClick={() => setExpandedReplyThreads((previous) => ({ ...previous, [comment.id]: !previous[comment.id] }))}
          >
            {repliesExpanded ? 'Cavabları gizlət' : <>Cavabları göstər (<span className={styles.commentRepliesCount}>{childComments.length}</span>)</>}
          </button>
        )}
        {repliesExpanded && childComments.map((child) => renderComment(child, depth + 1))}
      </div>
    );
  };

  return (
    <div className={styles.modalOverlay + " " + styles.commentsSheetOverlay} onClick={onClose}>
      <div className={styles.modalSheet + ' ' + styles.commentsSheet} onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Şərhlər">
        <div className={styles.commentsSheetHead}>
          <h2 className={styles.commentsHeading}><span>💬 Şərhlər</span><span className={styles.commentsTotal}>{comments.length}</span></h2>
          <button type="button" className={styles.commentsCloseBtn} onClick={onClose} aria-label="Bağla">
            <svg className={styles.commentsCloseGlyph} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <defs>
                <linearGradient id="commentsCloseGradient" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#28b9e8" />
                  <stop offset="55%" stopColor="#8062e8" />
                  <stop offset="100%" stopColor="#a44fe7" />
                </linearGradient>
              </defs>
              <path d="M7 7L17 17M17 7L7 17" fill="none" stroke="url(#commentsCloseGradient)" strokeWidth="2.4" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <div className={styles.commentsTabs} role="tablist" aria-label="Şərhlərin sıralanması">
          <button type="button" role="tab" aria-selected={activeTab === 'top'} className={activeTab === 'top' ? styles.commentsTabActive : ''} onClick={() => setActiveTab('top')}>Ən yaxşılar</button>
          <button type="button" role="tab" aria-selected={activeTab === 'new'} className={activeTab === 'new' ? styles.commentsTabActive : ''} onClick={() => setActiveTab('new')}>Ən yenilər</button>
          <button type="button" role="tab" aria-selected={activeTab === 'author'} className={activeTab === 'author' ? styles.commentsTabActive : ''} onClick={() => setActiveTab('author')}>Müəllifin seçimləri</button>
        </div>
        <div className={styles.commentsList}>
          {error && <div className={styles.commentsError}>{error}</div>}
          {roots.length === 0
            ? <div className={styles.commentsEmpty}>{activeTab === 'author'
              ? ('Paylaşım müəllifinin bəyəndiyi şərhlər burada görünəcək.')
              : 'İlk şərhi sən yaz!'}</div>
            : roots.map((comment) => renderComment(comment))}
        </div>
        <div className={styles.commentQuickReactions} aria-label="Sürətli reaksiyalar">
          {[
            { label: 'Gülüş', emoji: '😂', icon: 'laugh' },
            { label: 'Ürək', emoji: '❤️', icon: 'heart' },
            { label: 'Bərk gülüş', emoji: '🤣', icon: 'rolling' },
            { label: 'Bəyən', emoji: '👍', icon: 'like' },
            { label: 'Sevgi', emoji: '😍', icon: 'love' },
            { label: 'Alov', emoji: '🔥', icon: 'fire' },
          ].map((reaction) => (
            <button key={reaction.icon} type="button" aria-label={reaction.label} title={reaction.label}
              onClick={() => { setText((value) => (value + reaction.emoji).slice(0, 500)); }}>
              <svg className={styles.commentReactionIcon} viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
                <defs>
                  <linearGradient id={`commentReactionGradient-${reaction.icon}`} x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#3b82f6" />
                    <stop offset="52%" stopColor="#6366f1" />
                    <stop offset="100%" stopColor="#9333ea" />
                  </linearGradient>
                </defs>
                <g stroke={`url(#commentReactionGradient-${reaction.icon})`} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                  {reaction.icon === 'heart' && <path d="M20.8 4.8a5.5 5.5 0 0 0-7.8 0L12 5.9l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.3 1-1.1a5.5 5.5 0 0 0 0-7.8Z" fill={`url(#commentReactionGradient-${reaction.icon})`} fillOpacity=".18" />}
                  {(reaction.icon === 'laugh' || reaction.icon === 'rolling' || reaction.icon === 'love') && <><circle cx="12" cy="12" r="9.2" fill={`url(#commentReactionGradient-${reaction.icon})`} fillOpacity=".12" /><path d={reaction.icon === 'love' ? "M7.5 9.5c.8-1.4 2.4-1.4 3.2 0M13.3 9.5c.8-1.4 2.4-1.4 3.2 0M8 14c1 2.1 2.4 3 4 3s3-1 4-3" : "M7.5 9.5c.8-1.4 2.4-1.4 3.2 0M13.3 9.5c.8-1.4 2.4-1.4 3.2 0M7.5 13.5c1.1 2.6 3 3.7 4.5 3.7s3.4-1.1 4.5-3.7"} />{reaction.icon === 'rolling' && <path d="M4 18.5c2.2 1.7 4.8 2.5 8 2.5" />}{reaction.icon === 'love' && <><path d="m8.8 10 1.1 1.1-1.1 1.1-1.1-1.1ZM15.2 10l1.1 1.1-1.1 1.1-1.1-1.1Z" fill={`url(#commentReactionGradient-${reaction.icon})`} /><path d="M12 18.5v.1" /></>}</>}
                  {reaction.icon === 'like' && <path d="M7.5 10.5v9H5a1.5 1.5 0 0 1-1.5-1.5v-6a1.5 1.5 0 0 1 1.5-1.5h2.5Zm0 0 4-7c1.4 0 2.1 1 1.7 2.5l-.8 4h5.2a1.8 1.8 0 0 1 1.8 2.1l-1.2 6a1.8 1.8 0 0 1-1.8 1.4H7.5" fill={`url(#commentReactionGradient-${reaction.icon})`} fillOpacity=".16" />}
                  {reaction.icon === 'fire' && <path d="M12 22c4 0 6.5-2.7 6.5-6.5 0-2.8-1.6-5-4.2-7.5-.1 1.9-1 3-2 3.5C12.4 8 10.5 4.8 8 3c.4 3.8-2.5 6-2.5 10.5C5.5 18.2 8 22 12 22Z" fill={`url(#commentReactionGradient-${reaction.icon})`} fillOpacity=".2" />}
                </g>
              </svg>
            </button>
          ))}
        </div>
        {!editingComment && (
          <form className={styles.commentForm} onSubmit={handleSubmit}>
            <div className={styles.commentComposerRow}>
              {currentUserAvatar
                ? <NextImage unoptimized width={36} height={36} src={currentUserAvatar} alt="" className={styles.commentComposerAvatar} />
                : <div className={styles.commentComposerAvatarFallback}>{(currentUserName || 'S').charAt(0).toUpperCase()}</div>}
              <input ref={commentInputRef} type="text" value={text} onChange={(e) => setText(e.target.value.slice(0, 500))} placeholder={replyTo ? 'Cavabını yaz...' : 'Şərh yaz...'} className={styles.commentInput} maxLength={500} disabled={loading} />
              <button type="submit" className={styles.commentSubmit} aria-label={replyTo ? 'Cavabı göndər' : 'Şərhi göndər'} title={replyTo ? 'Cavabı göndər' : 'Şərhi göndər'} disabled={loading || !text.trim()}>{loading ? '…' : '➤'}</button>
            </div>
            <div className={styles.commentCharacterCount}>{text.length}/500</div>
          </form>
        )}
      </div>
    </div>
  );
}
