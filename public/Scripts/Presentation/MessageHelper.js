(function (Root, Factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = Factory();
  } else {
    Root.MessageHelper = Factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const UrlCandidatePattern = /(https?:\/\/[^\s<>]+|www\.[^\s<>]+)/gi;
  const TrailingPunctuation = /[.,;:!?"'…]+$/;
  const BalancedPairs = [
    ['(', ')'],
    ['[', ']']
  ];
  const InteractiveSelector = 'button, input, textarea, select, [data-no-longpress]';

  function CountChar(Text, Char) {
    let Count = 0;
    for (let Index = 0; Index < Text.length; Index++) {
      if (Text[Index] === Char) Count += 1;
    }
    return Count;
  }

  /**
   * Trims trailing sentence punctuation from a URL while preserving
   * balanced parentheses/brackets (e.g. Wikipedia links).
   */
  function TrimTrailingUrlPunctuation(RawUrl) {
    let Value = String(RawUrl || '');
    let Changed = true;

    while (Changed && Value.length > 0) {
      Changed = false;
      const Stripped = Value.replace(TrailingPunctuation, '');
      if (Stripped !== Value) {
        Value = Stripped;
        Changed = true;
      }

      for (const [OpenChar, CloseChar] of BalancedPairs) {
        if (Value.endsWith(CloseChar) && CountChar(Value, CloseChar) > CountChar(Value, OpenChar)) {
          Value = Value.slice(0, -1);
          Changed = true;
        }
      }
    }

    return Value;
  }

  /**
   * Validates and normalizes a URL candidate to a safe http(s) href.
   * Returns null for unsupported protocols or invalid hostnames.
   */
  function NormalizeSafeHref(RawUrl) {
    if (typeof RawUrl !== 'string' || !RawUrl.trim()) return null;
    const WithScheme = /^https?:\/\//i.test(RawUrl) ? RawUrl : `https://${RawUrl}`;
    try {
      const Parsed = new URL(WithScheme);
      if (Parsed.protocol !== 'http:' && Parsed.protocol !== 'https:') return null;
      const Host = Parsed.hostname || '';
      if (!Host || (Host !== 'localhost' && !Host.includes('.'))) return null;
      if (Host.startsWith('.') || Host.endsWith('.')) return null;
      return Parsed.href;
    } catch (_) {
      return null;
    }
  }

  /**
   * Splits plain text into safe 'text' and 'link' tokens.
   */
  function TokenizeMessageLinks(Text) {
    const Source = String(Text == null ? '' : Text);
    if (!Source) return [];

    const Tokens = [];
    let Cursor = 0;
    UrlCandidatePattern.lastIndex = 0;

    let Match;
    while ((Match = UrlCandidatePattern.exec(Source)) !== null) {
      const MatchStart = Match.index;
      const RawCandidate = Match[0];

      if (/^www\./i.test(RawCandidate) && MatchStart > 0) {
        const PrevChar = Source[MatchStart - 1];
        if (/[a-zA-Z0-9._/:@-]/.test(PrevChar)) {
          continue;
        }
      }

      const CleanUrl = TrimTrailingUrlPunctuation(RawCandidate);
      const Href = NormalizeSafeHref(CleanUrl);
      if (!Href) continue;

      if (MatchStart > Cursor) {
        Tokens.push({ Type: 'text', Text: Source.slice(Cursor, MatchStart) });
      }
      Tokens.push({ Type: 'link', Text: CleanUrl, Href });
      Cursor = MatchStart + CleanUrl.length;
      UrlCandidatePattern.lastIndex = Cursor;
    }

    if (Cursor < Source.length) {
      Tokens.push({ Type: 'text', Text: Source.slice(Cursor) });
    }

    return Tokens;
  }

  /**
   * Renders plain text with clickable, XSS-safe links into a DOM container.
   */
  function RenderMessageText(Container, Text) {
    if (!Container) return;
    Container.textContent = '';

    const Tokens = TokenizeMessageLinks(Text);
    for (const Token of Tokens) {
      if (Token.Type === 'link') {
        const LinkEl = document.createElement('a');
        LinkEl.className = 'msg-link';
        LinkEl.href = Token.Href;
        LinkEl.target = '_blank';
        LinkEl.rel = 'noopener noreferrer';
        LinkEl.textContent = Token.Text;
        Container.appendChild(LinkEl);
      } else {
        Container.appendChild(document.createTextNode(Token.Text));
      }
    }
  }

  function LegacyExecCopy(Text) {
    if (typeof document === 'undefined' || !document.body) return false;
    const Area = document.createElement('textarea');
    Area.value = Text;
    Area.setAttribute('readonly', '');
    Area.style.position = 'fixed';
    Area.style.top = '-9999px';
    Area.style.left = '-9999px';
    Area.style.opacity = '0';
    document.body.appendChild(Area);
    const Selection = document.getSelection();
    const SavedRange = Selection && Selection.rangeCount > 0 ? Selection.getRangeAt(0) : null;
    Area.focus();
    Area.select();
    Area.setSelectionRange(0, Area.value.length);

    let Copied = false;
    try {
      Copied = document.execCommand('copy');
    } catch (_) {
      Copied = false;
    }

    document.body.removeChild(Area);
    if (SavedRange && Selection) {
      Selection.removeAllRanges();
      Selection.addRange(SavedRange);
    }
    return Copied;
  }

  async function CopyText(Text) {
    const Value = String(Text == null ? '' : Text);
    if (!Value) return false;

    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(Value);
        return true;
      } catch (_) {
        // Fallback for non-HTTPS contexts or strict transient-activation rules.
      }
    }
    return LegacyExecCopy(Value);
  }

  function TriggerCopyFeedback(Target) {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(10);
      }
    } catch (_) {}

    if (!Target) return;
    Target.classList.remove('is-pressing');
    Target.classList.add('is-copied');
    setTimeout(() => Target.classList.remove('is-copied'), 280);
  }

  /**
   * Enables delegated long-press copy on any descendant with [data-copy-text].
   */
  function AttachLongPressCopy(Container, Options = {}) {
    if (!Container) return () => {};

    const HoldMs = Options.HoldMs || 420;
    const PressVisualDelayMs = 110;
    const MoveThresholdPx = Options.MoveThresholdPx || 8;
    const OnCopied = typeof Options.OnCopied === 'function' ? Options.OnCopied : null;
    const OnError = typeof Options.OnError === 'function' ? Options.OnError : null;

    let ActivePress = null;
    let SuppressNextClick = false;
    let SuppressClickUntil = 0;
    let LastTouchLongPressAt = 0;
    let PendingGestureCopy = null;

    function ClearActivePress() {
      if (!ActivePress) return;
      clearTimeout(ActivePress.VisualTimer);
      clearTimeout(ActivePress.HoldTimer);
      if (ActivePress.Target) {
        ActivePress.Target.classList.remove('is-pressing');
      }
      ActivePress = null;
    }

    function CompleteCopySuccess(Text, Target) {
      TriggerCopyFeedback(Target);
      if (OnCopied) OnCopied(Text, Target);
    }

    const OnPointerDown = (Ev) => {
      SuppressNextClick = false;
      SuppressClickUntil = 0;

      if (Ev.button !== undefined && Ev.button !== 0 && Ev.pointerType === 'mouse') return;
      if (!Ev.target || typeof Ev.target.closest !== 'function') return;
      if (Ev.target.closest(InteractiveSelector)) return;

      const Target = Ev.target.closest('[data-copy-text]');
      if (!Target || !Container.contains(Target)) return;

      const CopyValue = Target.dataset.copyText || '';
      if (!CopyValue) return;

      ClearActivePress();

      const PressState = {
        PointerId: Ev.pointerId,
        PointerType: Ev.pointerType || 'touch',
        StartX: Ev.clientX,
        StartY: Ev.clientY,
        Target,
        CopyValue,
        Triggered: false,
        VisualTimer: null,
        HoldTimer: null
      };

      PressState.VisualTimer = setTimeout(() => {
        if (ActivePress === PressState) {
          Target.classList.add('is-pressing');
        }
      }, PressVisualDelayMs);

      PressState.HoldTimer = setTimeout(async () => {
        if (ActivePress !== PressState) return;
        PressState.Triggered = true;
        SuppressNextClick = true;
        SuppressClickUntil = Date.now() + 650;
        if (PressState.PointerType !== 'mouse') {
          LastTouchLongPressAt = Date.now();
        }
        Target.classList.remove('is-pressing');

        const Ok = await CopyText(CopyValue);
        if (Ok) {
          CompleteCopySuccess(CopyValue, Target);
        } else {
          PendingGestureCopy = { Text: CopyValue, Target };
        }
      }, HoldMs);

      ActivePress = PressState;
    };

    const OnPointerMove = (Ev) => {
      if (!ActivePress || Ev.pointerId !== ActivePress.PointerId) return;
      const Dist = Math.hypot(Ev.clientX - ActivePress.StartX, Ev.clientY - ActivePress.StartY);
      if (Dist > MoveThresholdPx) {
        ClearActivePress();
      }
    };

    const OnPointerUp = (Ev) => {
      if (PendingGestureCopy) {
        const Pending = PendingGestureCopy;
        PendingGestureCopy = null;
        const Ok = LegacyExecCopy(Pending.Text);
        if (Ok) {
          CompleteCopySuccess(Pending.Text, Pending.Target);
        } else if (OnError) {
          OnError();
        }
      }
      if (!ActivePress || (Ev.pointerId !== undefined && Ev.pointerId !== ActivePress.PointerId)) return;
      ClearActivePress();
    };

    const OnPointerCancel = (Ev) => {
      PendingGestureCopy = null;
      if (!ActivePress || (Ev.pointerId !== undefined && Ev.pointerId !== ActivePress.PointerId)) return;
      ClearActivePress();
    };

    const OnContextMenu = (Ev) => {
      const IsTouchPress = ActivePress && ActivePress.PointerType !== 'mouse';
      const RecentTouchLongPress = Date.now() - LastTouchLongPressAt < 800;
      if (IsTouchPress || RecentTouchLongPress) {
        Ev.preventDefault();
      }
    };

    const OnClickCapture = (Ev) => {
      if (SuppressNextClick && Date.now() <= SuppressClickUntil) {
        SuppressNextClick = false;
        SuppressClickUntil = 0;
        Ev.preventDefault();
        Ev.stopPropagation();
      }
    };

    Container.addEventListener('pointerdown', OnPointerDown);
    Container.addEventListener('pointermove', OnPointerMove);
    Container.addEventListener('pointerup', OnPointerUp);
    Container.addEventListener('pointercancel', OnPointerCancel);
    Container.addEventListener('contextmenu', OnContextMenu);
    Container.addEventListener('click', OnClickCapture, true);

    return () => {
      ClearActivePress();
      Container.removeEventListener('pointerdown', OnPointerDown);
      Container.removeEventListener('pointermove', OnPointerMove);
      Container.removeEventListener('pointerup', OnPointerUp);
      Container.removeEventListener('pointercancel', OnPointerCancel);
      Container.removeEventListener('contextmenu', OnContextMenu);
      Container.removeEventListener('click', OnClickCapture, true);
    };
  }

  /**
   * Manages sticky-bottom scrolling, scroll-to-bottom button visibility,
   * and unread incoming-message counts for a scrollable chat container.
   */
  function CreateChatScrollController(Box, ButtonEl, BadgeEl, Options = {}) {
    const FollowThresholdPx = Options.FollowThresholdPx || 56;
    const ShowButtonThresholdPx = Options.ShowButtonThresholdPx || 100;
    const SettleBottomPx = 40;

    let UnreadCount = 0;
    let FollowingBottom = true;
    let SmoothScrolling = false;
    let SmoothTimer = null;
    let LastKnownScrollTop = 0;

    function GetDistanceFromBottom() {
      if (!Box) return 0;
      return Math.max(0, Box.scrollHeight - Box.scrollTop - Box.clientHeight);
    }

    function IsVisible() {
      return Boolean(Box && Box.clientHeight > 0);
    }

    function IsFollowingBottom() {
      if (!IsVisible()) return FollowingBottom;
      return FollowingBottom && (SmoothScrolling || GetDistanceFromBottom() <= FollowThresholdPx);
    }

    function UpdateUi() {
      if (!ButtonEl) return;
      const Dist = GetDistanceFromBottom();
      const ShouldShow = UnreadCount > 0 || (IsVisible() && !SmoothScrolling && Dist > ShowButtonThresholdPx);
      ButtonEl.classList.toggle('hidden', !ShouldShow);

      if (BadgeEl) {
        BadgeEl.classList.toggle('hidden', UnreadCount <= 0);
        if (UnreadCount > 0) {
          BadgeEl.textContent = UnreadCount > 99 ? '99+' : String(UnreadCount);
        }
      }
    }

    function StopSmoothScroll() {
      SmoothScrolling = false;
      clearTimeout(SmoothTimer);
      SmoothTimer = null;
    }

    function ScrollToBottom(Smooth = false) {
      if (!Box) return;
      UnreadCount = 0;
      FollowingBottom = true;

      if (Smooth && typeof Box.scrollTo === 'function') {
        StopSmoothScroll();
        SmoothScrolling = true;
        SmoothTimer = setTimeout(() => {
          SmoothScrolling = false;
          UpdateUi();
        }, 450);
        Box.scrollTo({ top: Box.scrollHeight, behavior: 'smooth' });
      } else {
        StopSmoothScroll();
        Box.scrollTop = Box.scrollHeight;
        LastKnownScrollTop = Box.scrollTop;
      }
      UpdateUi();
    }

    function NotifyNewMessages(Count = 1) {
      if (Count <= 0) return;
      FollowingBottom = false;
      UnreadCount += Count;
      UpdateUi();
    }

    function Reset() {
      StopSmoothScroll();
      UnreadCount = 0;
      FollowingBottom = true;
      LastKnownScrollTop = 0;
      UpdateUi();
    }

    function SyncAfterLayout() {
      if (!IsVisible()) return;
      if (FollowingBottom) {
        Box.scrollTop = Box.scrollHeight;
        LastKnownScrollTop = Box.scrollTop;
        UnreadCount = 0;
      } else {
        if (Box.scrollTop === 0 && LastKnownScrollTop > 0) {
          Box.scrollTop = LastKnownScrollTop;
        }
        if (GetDistanceFromBottom() <= SettleBottomPx) {
          FollowingBottom = true;
          UnreadCount = 0;
        }
      }
      UpdateUi();
    }

    const OnScroll = () => {
      if (!IsVisible()) return;
      LastKnownScrollTop = Box.scrollTop;
      const Dist = GetDistanceFromBottom();
      if (Dist <= SettleBottomPx) {
        StopSmoothScroll();
        FollowingBottom = true;
        UnreadCount = 0;
      } else if (!SmoothScrolling) {
        FollowingBottom = Dist <= FollowThresholdPx;
      }
      UpdateUi();
    };

    const OnUserInterrupt = () => {
      if (SmoothScrolling) {
        StopSmoothScroll();
        FollowingBottom = GetDistanceFromBottom() <= FollowThresholdPx;
        UpdateUi();
      }
    };

    const OnButtonClick = () => ScrollToBottom(true);

    if (Box) {
      Box.addEventListener('scroll', OnScroll, { passive: true });
      Box.addEventListener('wheel', OnUserInterrupt, { passive: true });
      Box.addEventListener('pointerdown', OnUserInterrupt, { passive: true });
    }
    if (ButtonEl) {
      ButtonEl.addEventListener('click', OnButtonClick);
    }

    return {
      IsFollowingBottom,
      ScrollToBottom,
      NotifyNewMessages,
      Reset,
      SyncAfterLayout,
      GetUnreadCount: () => UnreadCount,
      Destroy() {
        StopSmoothScroll();
        if (Box) {
          Box.removeEventListener('scroll', OnScroll);
          Box.removeEventListener('wheel', OnUserInterrupt);
          Box.removeEventListener('pointerdown', OnUserInterrupt);
        }
        if (ButtonEl) {
          ButtonEl.removeEventListener('click', OnButtonClick);
        }
      }
    };
  }

  return {
    TrimTrailingUrlPunctuation,
    NormalizeSafeHref,
    TokenizeMessageLinks,
    RenderMessageText,
    CopyText,
    AttachLongPressCopy,
    CreateChatScrollController
  };
}));
