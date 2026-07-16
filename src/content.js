import './styles/content.css';

(function initZensnapBar() {
  const ROOT_ID = 'zensnap-floating-bar';
  const SCRIPT_VERSION = '1.9.0';

  function storageGet(keys) {
    return new Promise((resolve, reject) => {
      try {
        if (!chrome?.storage?.local) {
          reject(new Error('chrome.storage unavailable'));
          return;
        }
        chrome.storage.local.get(keys, (result) => {
          const err = chrome.runtime?.lastError;
          if (err) reject(new Error(err.message));
          else resolve(result || {});
        });
      } catch (error) {
        reject(error);
      }
    });
  }

  function showToast(message, tone = 'ok') {
    const existing = document.getElementById('zensnap-toast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.id = 'zensnap-toast';
    toast.textContent = message;
    toast.setAttribute('data-tone', tone);
    Object.assign(toast.style, {
      position: 'fixed',
      left: '50%',
      bottom: '88px',
      transform: 'translateX(-50%)',
      zIndex: '2147483647',
      maxWidth: 'min(520px, calc(100vw - 24px))',
      padding: '10px 14px',
      borderRadius: '12px',
      background: '#0d1e1c',
      border: tone === 'warn' ? '1px solid rgba(255,138,101,0.55)' : '1px solid rgba(30,178,166,0.45)',
      color: tone === 'warn' ? '#ffd7c8' : '#e8f3f1',
      fontFamily: 'Segoe UI, SF Pro Display, system-ui, sans-serif',
      fontSize: '12px',
      fontWeight: '650',
      lineHeight: '1.35',
      textAlign: 'center',
      boxShadow: '0 12px 32px rgba(0,0,0,0.45)',
      pointerEvents: 'none',
    });
    document.documentElement.appendChild(toast);
    window.setTimeout(() => toast.remove(), 4000);
  }

  function isLikelyZendesk() {
    const host = location.hostname.toLowerCase();
    if (
      host.includes('zendesk.com') ||
      host.includes('zdusercontent.com') ||
      host.includes('zopim.com')
    ) {
      return true;
    }

    return Boolean(
      document.querySelector('[data-test-id="omni-composer-text-area"]') ||
        document.querySelector('[data-test-id="composer-text-field"]') ||
        document.querySelector('[data-test-id="ticket-pane"]') ||
        document.querySelector('[data-garden-id]') ||
        document.querySelector('[data-product="support"]') ||
        document.querySelector('.ck-editor__editable[contenteditable="true"]')
    );
  }

  function decodeEntities(value) {
    return String(value || '')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'")
      .replace(/&#x([0-9a-f]+);/gi, (_, hex) =>
        String.fromCharCode(parseInt(hex, 16))
      )
      .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)));
  }

  function cleanText(value) {
    return decodeEntities(String(value || ''))
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\u00a0/g, ' ')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n[ \t]+/g, '\n')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function unique(list) {
    const seen = new Set();
    return list.filter((item) => {
      const key = String(item || '')
        .toLowerCase()
        .trim();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function isNoise(text) {
    const t = String(text || '').toLowerCase();
    return (
      !t ||
      t.length < 3 ||
      /this (email|message) was sent|do not reply|unsubscribe|privacy policy|copyright|sent from my|get outlook|confidentiality notice/.test(
        t
      ) ||
      /internal assign|customer success team|update is required|reopened to follow-up|sync from traider|checking customer analytics/.test(
        t
      ) ||
      /⛔\s*don't|don't reply|auto[- ]?generated|mailer-daemon/.test(t) ||
      /במידת הצורך|צרפו צילומי מסך|פעולות פיננסיות|מספר הזמנה:|תיאור הפנייה|מה נדרש לבצע|סטטוס ופעולות/.test(
        text || ''
      )
    );
  }

  function stripSignatureAndQuotes(text) {
    let body = cleanText(text);
    if (!body) return '';

    body = body.split(/\nOn .+ wrote:\s*/i)[0];
    body = body.split(/\nFrom:\s.+\nSent:\s/i)[0];
    body = body.split(/\n_{5,}\n/)[0];
    body = body.split(/\n-{5,}\n/)[0];

    const signatureSplit =
      /\n(?:--|__|best regards|kind regards|thanks(?: and regards)?|sent from my|get outlook for|בברכה|בכבוד רב|תודה(?:,|\s+רבה)?\s*,)\b/i;
    body = body.split(signatureSplit)[0];

    body = body
      .split('\n')
      .filter((line) => !/^>+\s?/.test(line.trim()))
      .filter((line) => !/^(from|sent|to|subject|date):/i.test(line.trim()))
      .join('\n');

    body = body
      .split('\n')
      .filter((line) => {
        const l = line.trim();
        if (!l) return true;
        if (/^[\w.+-]+@[\w.-]+\.\w+$/i.test(l)) return false;
        if (/^(\+|0)\d[\d\s()-]{6,}$/.test(l)) return false;
        if (/^(tel|phone|mobile|fax)\s*:/i.test(l)) return false;
        return true;
      })
      .join('\n');

    return cleanText(body);
  }

  function isAgentUser(user = {}) {
    const role = String(user.role || '').toLowerCase();
    return role === 'agent' || role === 'admin' || role === 'administrator';
  }

  function isCustomerComment(comment) {
    if (!comment?.public) return false;
    if (isAgentUser(comment)) return false;
    const role = String(comment.role || '').toLowerCase();
    return role === 'end-user' || role === '' || role === 'enduser';
  }

  function short(text, max = 110) {
    const cleaned = stripSignatureAndQuotes(text)
      .split('\n')
      .map((line) => cleanText(line))
      .filter((line) => line && !isNoise(line))
      .join(' · ');
    return cleaned.slice(0, max).trim();
  }

  function getTicketId() {
    const fromUrl = location.pathname.match(/tickets?\/(\d+)/i);
    if (fromUrl) return fromUrl[1];

    const hash = location.hash.match(/tickets?\/(\d+)/i);
    if (hash) return hash[1];

    const header = cleanText(
      document.querySelector('[data-test-id="header-tab-title"]')?.textContent || ''
    );
    const fromHeader = header.match(/#?(\d{4,})/);
    return fromHeader ? fromHeader[1] : '';
  }

  function apiBase() {
    return `${location.origin}/api/v2`;
  }

  async function apiGet(path) {
    const res = await fetch(`${apiBase()}${path}`, {
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`Zendesk API ${res.status}: ${path}`);
    }
    return res.json();
  }

  async function fetchTicketBundle(ticketId) {
    const [ticketRes, commentsRes, fieldsRes, sideRes, auditsRes] = await Promise.all([
      apiGet(`/tickets/${ticketId}.json`),
      apiGet(`/tickets/${ticketId}/comments.json?include=users`),
      apiGet('/ticket_fields.json').catch(() => ({ ticket_fields: [] })),
      apiGet(`/tickets/${ticketId}/side_conversations`).catch(() => ({
        side_conversations: [],
      })),
      apiGet(`/tickets/${ticketId}/audits.json`).catch(() => ({ audits: [] })),
    ]);

    const ticket = ticketRes.ticket;
    const comments = commentsRes.comments || [];
    const users = commentsRes.users || [];
    const fields = fieldsRes.ticket_fields || [];
    const sideConversationsRaw = sideRes.side_conversations || [];
    const audits = auditsRes.audits || [];

    const fieldNames = Object.fromEntries(
      fields.map((f) => [String(f.id), f.title || f.raw_title || String(f.id)])
    );

    // Map dropdown option values → human-readable names (e.g. name_modification → Name modification)
    const fieldOptionLabels = {};
    for (const f of fields) {
      const opts = f.custom_field_options || f.system_field_options || [];
      if (!opts.length) continue;
      fieldOptionLabels[String(f.id)] = Object.fromEntries(
        opts.map((o) => [
          String(o.value ?? o.id ?? ''),
          cleanText(o.name || o.raw_name || o.value || ''),
        ])
      );
    }

    const custom = {};
    for (const cf of ticket.custom_fields || []) {
      if (cf.value == null || cf.value === '' || cf.value === false) continue;
      const name = fieldNames[String(cf.id)] || `field_${cf.id}`;
      let value = Array.isArray(cf.value) ? cf.value.join(', ') : String(cf.value);
      const optMap = fieldOptionLabels[String(cf.id)];
      if (optMap) {
        if (Array.isArray(cf.value)) {
          value = cf.value.map((v) => optMap[String(v)] || String(v)).join(', ');
        } else if (optMap[String(cf.value)]) {
          value = optMap[String(cf.value)];
        }
      }
      const cleaned = cleanText(value);
      if (!cleaned || isNoise(cleaned)) continue;
      if (/special requests/i.test(name) && cleaned.length > 400) continue;
      custom[name] = cleaned.slice(0, 240);
    }

    // DOM sidebar scrape for visible dropdown selections (anchors Line 2 on topic)
    const domTicketFields = scrapeTicketFieldsFromDom();
    const ticketFields = buildTicketFieldsPayload(custom, domTicketFields);

    const userMap = Object.fromEntries(users.map((u) => [u.id, u]));
    const requesterId = ticket.requester_id;

    const commentRows = comments
      .map((c) => {
        const author = userMap[c.author_id] || {};
        const body = stripSignatureAndQuotes(c.plain_body || c.body || '');
        return {
          id: c.id,
          public: Boolean(c.public),
          createdAt: c.created_at,
          author: author.name || 'Unknown',
          role: author.role || '',
          authorId: c.author_id,
          isRequester: c.author_id === requesterId,
          body,
        };
      })
      .filter((c) => c.body && c.body.length >= 8 && !isNoise(c.body));

    const sideConversations = [];
    for (const sc of sideConversationsRaw.slice(0, 8)) {
      let messages = [];
      try {
        const eventsRes = await apiGet(
          `/tickets/${ticketId}/side_conversations/${sc.id}/events`
        );
        messages = extractSideEventMessages(eventsRes.events || []);
      } catch (_) {
        messages = [];
      }

      const participants = (sc.participants || [])
        .map((p) => p.name || p.email || '')
        .filter(Boolean)
        .slice(0, 6);

      const latestMessage =
        messages[messages.length - 1]?.body ||
        short(stripSignatureAndQuotes(sc.preview_text || ''), 220);

      sideConversations.push({
        id: String(sc.id),
        subject: cleanText(sc.subject || 'Side conversation'),
        state: sc.state || sc.status || '',
        updatedAt: sc.updated_at || sc.message_added_at || '',
        createdAt: sc.created_at || '',
        waitingOn:
          sc.state === 'open' || /await|pending|open/i.test(sc.state || '')
            ? participants.join(', ') || 'external party'
            : '—',
        preview: short(sc.preview_text || '', 280),
        latestMessage,
        messages: messages.slice(-12),
        participants,
        source: 'api',
      });
    }

    // Expand unread side conversations (blue dots) so full email bodies load into the DOM
    const unreadExpanded = await expandUnreadSideConversations();

    // Merge/augment with DOM-scraped side conversation panels (visible UI)
    const domSides = scrapeSideConversationsFromDom();
    const mergedSides = mergeSideConversations(
      mergeSideConversations(sideConversations, unreadExpanded),
      domSides
    );

    const reopenSignals = [];
    for (const audit of audits.slice(-30)) {
      for (const event of audit.events || []) {
        if (event.field_name === 'status') {
          const prev = String(event.previous_value || '').toLowerCase();
          const next = String(event.value || '').toLowerCase();
          if (
            ['solved', 'closed', 'hold', 'pending'].includes(prev) &&
            ['open', 'new'].includes(next)
          ) {
            reopenSignals.push(
              `Status ${prev} → ${next} at ${audit.created_at || ''}`
            );
          }
        }
        if (
          event.type === 'Comment' &&
          /reopen|follow-?up|side conversation/i.test(event.body || '')
        ) {
          reopenSignals.push(short(event.body, 160));
        }
      }
    }

    if (mergedSides.some((s) => /open|pending|await/i.test(s.state || ''))) {
      const hasVendorReply = mergedSides.some((s) =>
        /hotel replied|unfortunately|no free cancellation|no refund|אין אפשרות|מסרב/i.test(
          [s.preview, s.latestMessage, ...(s.messages || []).map((m) => m.body)].join(
            ' '
          )
        )
      );
      if (!hasVendorReply) {
        reopenSignals.push('Open/unreplied side conversation detected');
      }
    }

    // Vendor milestone hints from side threads
    for (const s of mergedSides) {
      const blob = [s.latestMessage, s.preview, ...(s.messages || []).map((m) => m.body)]
        .join(' ')
        .toLowerCase();
      if (
        /informed the hotel|notified the hotel|advised the hotel|passed.*(arrival|late)|מסרנו למלון|עדכנו את המלון/.test(
          blob
        )
      ) {
        reopenSignals.push(
          `Vendor milestone in side conversation "${s.subject}": hotel was informed / update sent`
        );
      }
      if (
        /no free cancellation|no refund|non-?refundable|unfortunately.{0,60}cancel|אין אפשרות לזיכוי|מסרב/.test(
          blob
        )
      ) {
        reopenSignals.push(
          `Vendor rejection in side conversation "${s.subject}": hotel refused free cancel/refund`
        );
      }
      if (
        /still (working|looking|processing)|working on|will (update|get back)|עדיין מטפלים|יחזרו עם עדכון/.test(
          blob
        )
      ) {
        reopenSignals.push(
          `Vendor in-progress in side conversation "${s.subject}": still working / will update`
        );
      }
    }

    const compiledTicketHistory = compileTicketHistory(
      {
        ticket,
        comments: commentRows,
        sideConversations: mergedSides,
        custom,
      },
      ticketFields
    );

    return {
      ticket,
      custom,
      ticketFields,
      compiledTicketHistory,
      comments: commentRows,
      requesterId,
      sideConversations: mergedSides,
      reopenSignals: unique(reopenSignals).slice(-10),
    };
  }

  function isTopicRelatedFieldLabel(label) {
    return /ticket topic|booking modification|name modification|modification|elal|topic|שינוי|נושא|סוג פנייה|modification type/i.test(
      label
    );
  }

  function isReservationIdLabel(label) {
    // Prefer exact Reservation ID — do NOT match Supplier Name / generic הזמנה alone
    return (
      /^reservation\s*id$/i.test(label) ||
      /reservation\s*id/i.test(label) ||
      /^מספר הזמנה$/i.test(label) ||
      /^booking\s*id$/i.test(label)
    );
  }

  function looksLikeReservationId(value) {
    const v = cleanText(value || '').toUpperCase();
    if (!v) return false;
    // Multi-ID field: E55E-466B + 0771-316D + D821-D0BF
    if (/[+]|,|\s{2,}/.test(v)) {
      const parts = v.split(/\s*[+,]\s*|\s{2,}/).map((p) => p.trim()).filter(Boolean);
      return parts.length > 0 && parts.every((p) => looksLikeReservationId(p));
    }
    if (
      /CHECK-?OUT|CHECK-?IN|BREAKFAST|LATE|SUPERIOR|SUITE|ROOM|CORPORATE|PULLMAN|TGX|DOTW|EXPEDIA|TRAVCO|HOTELBEDS/i.test(
        v
      )
    ) {
      return false;
    }
    // Reject ISO/date fragments (07-15T09, 2026-07-15) that leaked as booking IDs
    if (
      /^\d{2}-\d{2}T\d{2}/.test(v) ||
      /^\d{4}-\d{2}-\d{2}/.test(v) ||
      /^\d{1,2}-\d{1,2}T/.test(v) ||
      /^T\d{2}$/.test(v)
    ) {
      return false;
    }
    // Must look like Arbitrip codes and include at least one digit (rejects TGX-DOTW)
    if (!/^[A-Z0-9]{2,6}-[A-Z0-9]{3,10}$/.test(v)) return false;
    if (!/\d/.test(v)) return false;
    return true;
  }

  function normalizeReservationIdValue(value) {
    const v = cleanText(value || '');
    if (!v) return '';
    if (looksLikeReservationId(v) && /[+]|,/.test(v)) {
      return v
        .split(/\s*[+,]\s*/)
        .map((p) => p.trim().toUpperCase())
        .filter((p) => looksLikeReservationId(p))
        .join(' + ');
    }
    if (looksLikeReservationId(v)) return v.toUpperCase();
    // Pull first real ID(s) embedded in a longer string
    const matches = v.match(/\b([A-Z0-9]{2,6}-[A-Z0-9]{3,10})\b/gi) || [];
    const good = matches.map((m) => m.toUpperCase()).filter((m) => looksLikeReservationId(m));
    if (good.length > 1) return [...new Set(good)].join(' + ');
    return good[0] || '';
  }

  function scrapeTicketFieldsFromDom() {
    const found = {};

    const roots = [
      ...document.querySelectorAll(
        [
          '[data-test-id*="ticket-fields"]',
          '[data-test-id*="ticket-property"]',
          '[data-test-id*="properties"]',
          '[data-test-id*="custom-field"]',
          '[data-garden-id="forms.field"]',
          'aside',
          '[role="complementary"]',
        ].join(',')
      ),
    ];

    // Walk labeled rows: Ticket topic, Booking modification, Reservation ID, etc.
    const labelNodes = [...document.querySelectorAll('label, span, div, p, dt, h3, h4')].filter(
      (el) => {
        const t = cleanText(el.textContent || '');
        return (
          t.length >= 4 &&
          t.length <= 80 &&
          (isTopicRelatedFieldLabel(t) || isReservationIdLabel(t))
        );
      }
    );

    for (const labelEl of labelNodes.slice(0, 40)) {
      const label = cleanText(labelEl.textContent || '');
      if (!label || /^side conversations$/i.test(label)) continue;

      let value = '';
      const fieldRoot =
        labelEl.closest('[data-garden-id="forms.field"], [data-test-id], li, section, div') ||
        labelEl.parentElement;

      // Selected dropdown / combobox / input value
      const valueEl =
        fieldRoot?.querySelector?.(
          [
            'input',
            'textarea',
            '[data-garden-id="dropdowns.combobox_value"]',
            '[data-garden-id="dropdowns.select_value"]',
            '[aria-haspopup="listbox"]',
            'button[aria-haspopup]',
            '[role="combobox"]',
            'select',
            '[data-test-id*="value"]',
            '[class*="selected" i]',
          ].join(',')
        ) || null;

      if (valueEl) {
        if (valueEl.tagName === 'SELECT') {
          value = cleanText(valueEl.options?.[valueEl.selectedIndex]?.text || valueEl.value || '');
        } else if (valueEl.tagName === 'INPUT' || valueEl.tagName === 'TEXTAREA') {
          value = cleanText(valueEl.value || valueEl.getAttribute('value') || '');
        } else {
          value = cleanText(valueEl.getAttribute('aria-label') || valueEl.textContent || '');
        }
      }

      // Sibling / next-line fallback
      if (!value || value === label) {
        const sibling =
          labelEl.nextElementSibling ||
          fieldRoot?.querySelector?.('button, [role="button"], [role="combobox"], input');
        value = cleanText(
          sibling?.value || sibling?.textContent || sibling?.getAttribute?.('value') || ''
        );
      }

      // Strip label echo and chrome
      value = value
        .replace(new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[:\\-]?\\s*`, 'i'), '')
        .replace(/\s+/g, ' ')
        .trim();

      if (!value || value.length < 2 || value.length > 120) continue;
      if (/^select|choose|none|-|—$/i.test(value)) continue;
      if (value === label) continue;

      found[label] = value;
    }

    // Broad scan of property list items: "Label\nValue"
    for (const root of roots.slice(0, 12)) {
      root.querySelectorAll('li, [role="listitem"], [data-test-id*="field"]').forEach((row) => {
        const text = cleanText(row.innerText || row.textContent || '');
        if (!text || text.length > 200) return;
        const lines = text
          .split('\n')
          .map((l) => cleanText(l))
          .filter(Boolean);
        if (lines.length < 2) return;
        const label = lines[0];
        const value = lines.slice(1).join(' · ');
        if (
          !isTopicRelatedFieldLabel(label) &&
          !isReservationIdLabel(label) &&
          !looksLikeReservationId(value)
        ) {
          return;
        }
        if (value && value.length >= 2 && value.length <= 120 && value !== label) {
          found[label] = value;
        }
      });
    }

    console.info('[Zensnap] DOM ticket fields', found);
    return found;
  }

  function buildTicketFieldsPayload(apiCustom = {}, domFields = {}) {
    const all = { ...apiCustom, ...domFields };

    // Prefer human-readable DOM values when API still has tags
    for (const [label, value] of Object.entries(domFields)) {
      if (value) all[label] = value;
    }

    const pick = (...patterns) => {
      for (const [label, value] of Object.entries(all)) {
        if (patterns.some((re) => re.test(label)) && value && !isNoise(value)) {
          return { label, value: short(value, 120) };
        }
      }
      // Also match when the VALUE itself is the classification
      for (const [label, value] of Object.entries(all)) {
        if (patterns.some((re) => re.test(value)) && value && !isNoise(value)) {
          return { label, value: short(value, 120) };
        }
      }
      return null;
    };

    const ticketTopic =
      pick(/ticket topic|elal.*topic|נושא/i) ||
      pick(/^topic$/i);
    const bookingModification =
      pick(/booking modification/i) ||
      pick(/name modification|modification type|סוג שינוי/i);
    const nameModification =
      pick(/name modification|שינוי שם/i) ||
      (bookingModification && /name/i.test(bookingModification.value)
        ? bookingModification
        : null);

    // Reservation ID from left sidebar / custom fields (e.g. E55E-466B + 0771-316D)
    let reservationId = '';
    const reservationPick = pick(
      /^reservation\s*id$/i,
      /reservation\s*id/i,
      /^מספר הזמנה$/i,
      /^booking\s*id$/i
    );
    if (reservationPick?.value) {
      reservationId = normalizeReservationIdValue(reservationPick.value);
    }
    if (!reservationId) {
      // Prefer labeled "Reservation ID" entries in all-map (skip Supplier Name)
      for (const [label, value] of Object.entries(all)) {
        if (/supplier/i.test(label)) continue;
        if (!isReservationIdLabel(label)) continue;
        const normalized = normalizeReservationIdValue(value);
        if (normalized) {
          reservationId = normalized;
          break;
        }
      }
    }
    if (!reservationId) {
      for (const [label, value] of Object.entries(all)) {
        if (/supplier|company|creator|invoice|board|currency|hotel email/i.test(label)) {
          continue;
        }
        const normalized = normalizeReservationIdValue(value);
        if (normalized) {
          reservationId = normalized;
          break;
        }
      }
    }

    const topicValues = unique(
      [
        ticketTopic?.value,
        bookingModification?.value,
        nameModification?.value,
        ...Object.values(domFields),
      ].filter(Boolean)
    );

    return {
      ticketTopic: ticketTopic?.value || '',
      ticketTopicLabel: ticketTopic?.label || '',
      bookingModification: bookingModification?.value || '',
      bookingModificationLabel: bookingModification?.label || '',
      nameModification: nameModification?.value || '',
      reservationId,
      // Flat map for prompt + local synthesizer
      all,
      // Concise list of classification values for Line 2 anchoring
      topicValues,
      summaryLine: topicValues.length
        ? topicValues.join(' | ')
        : Object.entries(all)
            .filter(([k]) => isTopicRelatedFieldLabel(k))
            .map(([k, v]) => `${k}: ${v}`)
            .slice(0, 6)
            .join(' | '),
    };
  }

  function isChromeNoiseText(text) {
    const t = cleanText(text || '');
    if (!t || t.length < 8) return true;
    if (t.length > 8000) return true;
    return (
      /zensnap|chrome-extension|javascript:|function\s*\(|\{[\s\S]{40,}\}/i.test(t) ||
      /^(add comment|public reply|internal note|side conversations|submit as|apply macros)$/i.test(
        t
      ) ||
      /^dom-(preview|list|panel|unread)/i.test(t)
    );
  }

  /**
   * Sweep visible Zendesk DOM for live email/comment/side-conversation text.
   * Prefer broad text containers over fragile class names.
   */
  function compileTicketHistoryFromDom() {
    const blocks = [];
    const seen = new Set();

    function pushBlock(source, author, body) {
      const cleanBody = cleanText(stripSignatureAndQuotes(body || ''));
      if (!cleanBody || cleanBody.length < 12 || isChromeNoiseText(cleanBody)) return;
      if (/^dom-preview:?$/i.test(cleanBody)) return;
      const key = cleanBody.slice(0, 120).toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      blocks.push({
        source,
        author: cleanText(author || '') || '',
        body: cleanBody.slice(0, 2500),
      });
    }

    // Main ticket conversation thread
    const threadRoots = [
      ...document.querySelectorAll(
        [
          '[data-test-id*="ticket-conversation"]',
          '[data-test-id*="conversation-view"]',
          '[data-test-id*="audit"]',
          '[data-test-id*="comment"]',
          '[data-test-id*="chat"]',
          '[data-test-id*="messaging"]',
          '[data-test-id*="message"]',
          '.zd-comment',
          '[class*="zd-comment"]',
          '[class*="chat" i]',
          '[class*="messaging" i]',
          'article',
          '[role="article"]',
          '[data-test-id*="omni-log"]',
          'main',
        ].join(',')
      ),
    ];

    const threadNodes = threadRoots.length
      ? threadRoots
      : [...document.querySelectorAll('main, [role="main"], body')];

    for (const root of threadNodes.slice(0, 40)) {
      // Prefer dedicated comment bodies
      const commentBodies = root.querySelectorAll(
        [
          '.zd-comment',
          '[class*="zd-comment"]',
          '[data-test-id*="comment-body"]',
          '[data-test-id*="message-body"]',
          '[data-test-id*="chat-message"]',
          '.ck-content',
          '[class*="CommentBody"]',
          '[class*="MessageBody"]',
          'p',
        ].join(',')
      );

      if (commentBodies.length) {
        commentBodies.forEach((node) => {
          // Skip tiny chrome paragraphs
          const text = node.innerText || node.textContent || '';
          if (cleanText(text).length < 20) return;
          // Avoid grabbing the entire main repeatedly
          if (node === root && cleanText(text).length > 4000) return;
          const authorGuess =
            cleanText(
              node
                .closest('article, [role="article"], li, section, div')
                ?.querySelector?.(
                  '[data-test-id*="actor"], [data-test-id*="author"], [class*="actor" i], strong, b'
                )?.textContent || ''
            ) || '';
          pushBlock('ticket-thread', authorGuess, text);
        });
      } else {
        const text = root.innerText || '';
        if (text.length > 40 && text.length < 12000) {
          pushBlock('ticket-thread', '', text);
        }
      }
    }

    // Side conversations — list + expanded workspace
    const sideRoots = [
      ...document.querySelectorAll(
        [
          '.side-conversations-list',
          '[class*="side-conversation"]',
          '[class*="SideConversation"]',
          '[data-test-id*="side-conversation"]',
          '[data-testid*="side-conversation"]',
          '[data-test-id*="side-conversation-workspace"]',
          '[role="dialog"]',
        ].join(',')
      ),
    ];

    for (const root of sideRoots.slice(0, 20)) {
      const text = root.innerText || root.textContent || '';
      if (cleanText(text).length < 20) continue;
      // Prefer message nodes inside
      const msgs = root.querySelectorAll(
        '[data-test-id*="message"], [class*="message" i], article, .ck-content, .zd-comment, p, pre'
      );
      if (msgs.length) {
        msgs.forEach((node) => {
          const body = node.innerText || node.textContent || '';
          if (cleanText(body).length < 16) return;
          pushBlock('side-conversation', '', body);
        });
      } else {
        pushBlock('side-conversation', '', text);
      }
    }

    // Heading-anchored side conversations section
    const sideHeading = [...document.querySelectorAll('h2, h3, span, div')].find((el) =>
      /^side conversations$/i.test(cleanText(el.textContent || '').slice(0, 40))
    );
    if (sideHeading) {
      const section =
        sideHeading.closest('section, aside, nav, div') || sideHeading.parentElement;
      const sectionText = cleanText(section?.innerText || '');
      if (sectionText.length > 30) {
        pushBlock('side-conversation', '', sectionText);
      }
    }

    console.info('[Zensnap] DOM history blocks', blocks.length);
    return blocks;
  }

  function compileTicketHistory(bundle, ticketFields) {
    const parts = [];
    const { ticket, comments = [], sideConversations = [], custom = {} } = bundle;
    const subject = cleanText(ticket?.raw_subject || ticket?.subject || '');

    parts.push('=== TICKET META ===');
    parts.push(`Subject: ${subject}`);
    parts.push(`Status: ${ticket?.status || ''}`);
    if (ticketFields?.reservationId) {
      parts.push(`Reservation ID: ${ticketFields.reservationId}`);
    }
    if (ticketFields?.summaryLine) {
      parts.push(`Ticket Fields: ${ticketFields.summaryLine}`);
    }
    const fieldLines = Object.entries(ticketFields?.all || custom || {})
      .filter(
        ([k, v]) =>
          v &&
          /ticket topic|booking modification|name modification|elal|topic|modification/i.test(
            k
          )
      )
      .map(([k, v]) => `${k}: ${v}`);
    if (fieldLines.length) {
      parts.push('Fields:');
      fieldLines.forEach((l) => parts.push(`- ${l}`));
    }

    parts.push('');
    parts.push('=== COMMENTS / EMAILS / INTERNAL NOTES (API, chronological) ===');
    const sortedComments = [...comments].sort(
      (a, b) => (Date.parse(a.createdAt || '') || 0) - (Date.parse(b.createdAt || '') || 0)
    );
    for (const c of sortedComments) {
      const kind = c.public
        ? c.isRequester
          ? 'CUSTOMER'
          : 'AGENT_PUBLIC'
        : 'INTERNAL_NOTE';
      const body = cleanText(c.body || '');
      if (!body || body.length < 8 || isChromeNoiseText(body)) continue;
      parts.push(`[${kind}] ${c.author || 'Unknown'} (${c.createdAt || ''}):`);
      parts.push(body.slice(0, 2500));
      parts.push('');
    }

    parts.push('=== SIDE CONVERSATIONS (API + expanded DOM) ===');
    parts.push(
      'IMPORTANT: Hotel/supplier replies in these threads are primary facts. Prefer payment, occupancy, room-type, and confirmation details from here over any canned template.'
    );
    for (const s of sideConversations) {
      const participantBlob = (s.participants || []).join(' ');
      const threadBlob = `${s.subject || ''} ${participantBlob} ${s.latestMessage || ''}`;
      let sideTag = 'SUPPLIER/HOTEL';
      if (/miki|mikinet/i.test(threadBlob)) sideTag = 'MIKI';
      else if (/hilton|home2|hotel|suites|marriott|hyatt|ihg/i.test(threadBlob)) {
        sideTag = 'HOTEL';
      } else if (/expedia|goglobal|travco|hotelbeds|intlservice/i.test(threadBlob)) {
        sideTag = 'SUPPLIER';
      }
      parts.push(
        `[${sideTag}] Thread: ${s.subject || 'Side conversation'} | state=${s.state || ''} | participants=${(s.participants || []).join(', ')}`
      );
      if (s.preview) parts.push(`Preview: ${cleanText(s.preview)}`);
      if (s.latestMessage) parts.push(`Latest: ${cleanText(s.latestMessage)}`);
      for (const m of s.messages || []) {
        const body = cleanText(m.body || '');
        if (!body || isChromeNoiseText(body)) continue;
        // Never prefix with "dom-preview:" — that leaked into summaries
        const who =
          m.from && !/^dom-|panel|unread|unknown$/i.test(m.from) ? m.from : 'Participant';
        parts.push(`${who}: ${body.slice(0, 2500)}`);
      }
      parts.push('');
    }

    parts.push('=== LIVE DOM SWEEP (visible page text) ===');
    const domBlocks = compileTicketHistoryFromDom();
    for (const b of domBlocks) {
      const who = b.author ? `${b.author}: ` : '';
      parts.push(`[${b.source}] ${who}${b.body}`);
      parts.push('');
    }

    // Deduplicate near-identical consecutive paragraphs
    const raw = parts.join('\n');
    const lines = raw.split('\n');
    const deduped = [];
    const seenLine = new Set();
    for (const line of lines) {
      const key = line.trim().slice(0, 100).toLowerCase();
      if (key && seenLine.has(key) && key.length > 40) continue;
      if (key.length > 40) seenLine.add(key);
      deduped.push(line);
    }

    const compiled = deduped
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
      .slice(0, 28000);

    console.info('[Zensnap] compiledTicketHistory length', compiled.length);
    return compiled;
  }

  function extractSideEventMessages(events) {
    const out = [];
    for (const event of events || []) {
      const msg = event.message || event;
      const raw =
        msg?.body ||
        msg?.content ||
        msg?.plain_body ||
        event.preview_text ||
        event.body ||
        '';
      const body = short(stripSignatureAndQuotes(raw), 280);
      if (!body || isNoise(body)) continue;
      const from =
        msg?.from?.name ||
        msg?.from?.email ||
        event.actor?.name ||
        event.author?.name ||
        msg?.sender ||
        '';
      out.push({
        from: cleanText(from) || 'unknown',
        body,
        at: event.created_at || msg?.created_at || '',
      });
    }
    return out;
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function looksLikeBlueUnreadDot(el) {
    if (!el || el.nodeType !== 1) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width < 4 || rect.width > 20 || rect.height < 4 || rect.height > 20) {
      return false;
    }
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    const bg = style.backgroundColor || '';
    const rgb = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
    if (!rgb) return false;
    const r = Number(rgb[1]);
    const g = Number(rgb[2]);
    const b = Number(rgb[3]);
    // Zendesk unread dots are typically blue / teal
    return b > 140 && b >= r + 15 && b >= g;
  }

  function itemHasUnreadMarker(item) {
    if (!item) return false;
    const aria = `${item.getAttribute('aria-label') || ''} ${item.getAttribute('title') || ''}`;
    const cls = String(item.className || '');
    if (/unread|has-new|new-message|unseen/i.test(`${aria} ${cls}`)) return true;
    if (
      item.querySelector(
        [
          '[class*="unread" i]',
          '[data-test-id*="unread" i]',
          '[data-testid*="unread" i]',
          '[aria-label*="unread" i]',
          '[class*="notification-dot" i]',
          '[class*="NotificationDot" i]',
          '[class*="status-indicator" i]',
          '[class*="badge" i][class*="new" i]',
        ].join(',')
      )
    ) {
      return true;
    }
    const dots = item.querySelectorAll('span, i, em, div, b');
    for (const el of dots) {
      if (looksLikeBlueUnreadDot(el)) return true;
    }
    return false;
  }

  function findUnreadSideConversationItems() {
    const roots = [
      ...document.querySelectorAll(
        [
          '.side-conversations-list',
          '[class*="side-conversations-list"]',
          '[class*="sideConversations"]',
          '[data-test-id*="side-conversation"]',
          '[data-testid*="side-conversation"]',
          'aside',
          'nav',
        ].join(',')
      ),
    ];

    const heading = [...document.querySelectorAll('h2, h3, span, div, p')].find((el) =>
      /^side conversations$/i.test(cleanText(el.textContent || '').slice(0, 40))
    );
    if (heading) {
      const section =
        heading.closest('section, aside, nav, [data-test-id], div') || heading.parentElement;
      if (section) roots.push(section);
    }

    const searchRoots = roots.length ? roots : [document.body];
    const candidates = [];
    for (const root of searchRoots) {
      root
        .querySelectorAll(
          'li, [role="listitem"], button, a, [role="button"], article, [class*="item" i], [class*="Item"]'
        )
        .forEach((el) => candidates.push(el));
    }

    const unread = [];
    const seen = new Set();
    for (const el of candidates) {
      if (!itemHasUnreadMarker(el)) continue;
      const clickable =
        el.closest('button, a, [role="button"], [role="listitem"], li, article') || el;
      if (seen.has(clickable)) continue;
      const label = cleanText(clickable.innerText || clickable.textContent || '');
      if (!label || label.length < 2) continue;
      if (/^side conversations$/i.test(label)) continue;
      if (/add side conversation|new side conversation/i.test(label)) continue;
      // Avoid giant containers
      if (label.length > 500) continue;
      seen.add(clickable);
      unread.push(clickable);
    }
    return unread.slice(0, 4);
  }

  function getSideConversationWorkspace() {
    return (
      document.querySelector('[data-test-id*="side-conversation-workspace"]') ||
      document.querySelector('[data-testid*="side-conversation-workspace"]') ||
      document.querySelector('[data-test-id*="sideConversation"]') ||
      document.querySelector('[class*="side-conversation-workspace" i]') ||
      document.querySelector('[class*="SideConversationWorkspace"]') ||
      [...document.querySelectorAll('[role="dialog"], [role="complementary"], aside')].find(
        (el) =>
          /side conversation|expedia|goglobal|travco|hotel|waiver|@/i.test(
            cleanText(el.innerText || '').slice(0, 400)
          )
      ) ||
      null
    );
  }

  async function waitForSidePanelContent(previousFingerprint, timeoutMs = 1600) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const panel = getSideConversationWorkspace();
      const text = cleanText(panel?.innerText || '');
      if (
        text.length >= 50 &&
        text !== previousFingerprint &&
        (/@|regards|dear\b|hi[, ]|hello|waiver|hotel|expedia|working|unfortunately|cancel|refund|update/i.test(
          text
        ) ||
          text.length > 140)
      ) {
        return panel;
      }
      await sleep(120);
    }
    return getSideConversationWorkspace();
  }

  function scrapeExpandedSidePanel(panel, meta = {}) {
    if (!panel) return null;
    const panelText = cleanText(panel.innerText || panel.textContent || '');
    if (panelText.length < 40) return null;

    const subjectEl =
      panel.querySelector('h1, h2, h3, [data-test-id*="subject"], [data-testid*="subject"]') ||
      null;
    const listLabel = cleanText(meta.listLabel || '');
    const subject =
      cleanText(subjectEl?.textContent || '') ||
      listLabel.split('\n').map((l) => cleanText(l)).filter(Boolean)[0] ||
      panelText.split('\n').map((l) => cleanText(l)).filter(Boolean)[0] ||
      'Side conversation';

    const messageNodes = panel.querySelectorAll(
      '[data-test-id*="message"], [data-testid*="message"], [class*="message" i], article, [role="article"], .ck-content, pre, p'
    );
    const messages = [];
    messageNodes.forEach((node) => {
      const raw = stripSignatureAndQuotes(node.innerText || node.textContent || '');
      const body = short(raw, 400);
      if (!body || body.length < 16 || isNoise(body)) return;
      if (body === subject) return;
      messages.push({ from: 'unread-panel', body, at: '' });
    });

    if (!messages.length) {
      const chunk = short(stripSignatureAndQuotes(panelText), 500);
      if (chunk) messages.push({ from: 'unread-panel', body: chunk, at: '' });
    }

    const uniqueMsgs = [];
    const seen = new Set();
    for (const m of messages.slice(-12)) {
      const key = m.body.slice(0, 90);
      if (seen.has(key)) continue;
      seen.add(key);
      uniqueMsgs.push(m);
    }
    if (!uniqueMsgs.length) return null;

    const latestMessage = uniqueMsgs[uniqueMsgs.length - 1]?.body || '';
    return {
      id: `dom-unread-${subject.slice(0, 36)}-${Date.now()}`,
      subject,
      state: 'open',
      updatedAt: new Date().toISOString(),
      createdAt: '',
      waitingOn: '—',
      preview: short(uniqueMsgs[0]?.body || latestMessage, 280),
      latestMessage: short(latestMessage, 400),
      messages: uniqueMsgs,
      participants: extractParticipantsFromText(`${subject} ${panelText}`),
      source: 'dom-unread-expand',
      unread: true,
    };
  }

  async function expandUnreadSideConversations() {
    const items = findUnreadSideConversationItems();
    if (!items.length) {
      console.info('[Zensnap] no unread side-conversation indicators');
      return [];
    }

    console.info('[Zensnap] expanding unread side conversations', items.length);
    showToast(`Opening ${items.length} unread side conversations…`);
    const results = [];

    for (const item of items) {
      const before = cleanText(getSideConversationWorkspace()?.innerText || '');
      const listLabel = cleanText(item.innerText || item.textContent || '');
      try {
        item.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      } catch (_) {
        /* ignore */
      }
      try {
        item.dispatchEvent(
          new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window })
        );
        item.dispatchEvent(
          new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window })
        );
        item.dispatchEvent(
          new MouseEvent('click', { bubbles: true, cancelable: true, view: window })
        );
        if (typeof item.click === 'function') item.click();
      } catch (clickError) {
        console.warn('[Zensnap] unread click failed', clickError);
      }

      await sleep(400);
      const panel = await waitForSidePanelContent(before);
      const scraped = scrapeExpandedSidePanel(panel, { listLabel });
      if (scraped) {
        console.info('[Zensnap] unread side body', scraped.subject, scraped.latestMessage?.slice(0, 120));
        results.push(scraped);
      } else {
        console.warn('[Zensnap] unread expand produced no body', listLabel.slice(0, 80));
      }
    }

    return results;
  }

  function scrapeSideConversationsFromDom() {
    const results = [];

    // List items / cards in the Side conversations rail (including collapsed previews)
    const listSelectors = [
      '.side-conversations-list',
      '.side-conversations-list li',
      '.side-conversations-list [role="listitem"]',
      '.side-conversations-list button',
      '.side-conversations-list a',
      '[class*="side-conversations-list"]',
      '[class*="sideConversationsList"]',
      '[data-test-id*="side-conversation"]',
      '[data-testid*="side-conversation"]',
      '[aria-label*="Side conversation" i]',
      'button[aria-label*="Side conversation" i]',
      '[class*="sideConversation"]',
      '[class*="SideConversation"]',
      '[class*="side-conversation-item"]',
      '[class*="StyledItem"]',
    ];

    const listNodes = [];
    for (const selector of listSelectors) {
      document.querySelectorAll(selector).forEach((el) => {
        // Prefer leaf-ish conversation cards over giant list wrappers
        if (el.matches('.side-conversations-list, [class*="side-conversations-list"]')) {
          el.querySelectorAll(
            'li, [role="listitem"], button, a, article, [class*="item"], [class*="Item"]'
          ).forEach((child) => listNodes.push(child));
          return;
        }
        listNodes.push(el);
      });
    }

    // Also catch visible "Side conversations" section children
    const sectionHeading = [...document.querySelectorAll('h2, h3, span, div, p')].find((el) =>
      /^side conversations$/i.test(cleanText(el.textContent || '').slice(0, 40))
    );
    if (sectionHeading) {
      const section =
        sectionHeading.closest('section, aside, [data-test-id], nav, div') ||
        sectionHeading.parentElement;
      section
        ?.querySelectorAll(
          'button, a, [role="button"], li, article, [class*="preview"], [class*="snippet"]'
        )
        .forEach((el) => listNodes.push(el));
    }

    const seenKeys = new Set();
    for (const node of listNodes.slice(0, 40)) {
      const previewEl = node.querySelector(
        '[class*="preview" i], [class*="Preview"], [class*="snippet" i], [data-test-id*="preview"], [data-testid*="preview"], p, span'
      );
      const text = cleanText(node.innerText || node.textContent || '');
      const previewText = cleanText(
        previewEl?.innerText || previewEl?.textContent || ''
      );
      if (!text || text.length < 8 || text.length > 800) continue;
      if (/^side conversations$/i.test(text)) continue;

      const lines = text
        .split('\n')
        .map((l) => cleanText(l))
        .filter(Boolean);
      const subject = lines[0] || text.slice(0, 80);
      if (/add side conversation|new side conversation/i.test(subject)) continue;

      const bodyLines = lines.slice(1).join(' · ');
      // Prefer dedicated preview node (often shows "Hi, Hotel replied…") over truncated card text
      const preview =
        short(
          previewText && previewText !== subject ? previewText : bodyLines || subject,
          260
        ) || '';
      const latestMessage = short(preview || bodyLines || '', 280);
      const key = `${subject}::${preview.slice(0, 60)}`.toLowerCase();
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      results.push({
        id: `dom-${subject.slice(0, 40)}-${results.length}`,
        subject,
        state: /closed|solved/i.test(text) ? 'closed' : 'open',
        updatedAt: '',
        createdAt: '',
        waitingOn: '—',
        preview,
        latestMessage,
        messages: latestMessage
          ? [{ from: 'Participant', body: latestMessage, at: '' }]
          : [],
        participants: extractParticipantsFromText(text),
        source: 'dom-list',
      });
    }

    // Open / focused side conversation panel messages
    const panelSelectors = [
      '[data-test-id*="side-conversation-workspace"]',
      '[data-test-id*="sideConversation"]',
      '[data-testid*="side-conversation"]',
      '[class*="side-conversation"] [class*="message"]',
      '[class*="SideConversation"]',
      '[role="dialog"]',
    ];

    for (const selector of panelSelectors) {
      const panels = document.querySelectorAll(selector);
      for (const panel of panels) {
        const panelText = cleanText(panel.innerText || '');
        if (panelText.length < 40) continue;
        if (
          !/side conversation|travco|hotel|supplier|vendor|goglobal|go.?global|@|unfortunately|refund|cancel/i.test(
            panelText
          )
        ) {
          continue;
        }

        const subjectEl =
          panel.querySelector('h1, h2, h3, [data-test-id*="subject"]') || null;
        const subject =
          cleanText(subjectEl?.textContent || '') ||
          panelText.split('\n').map((l) => cleanText(l)).filter(Boolean)[0] ||
          'Side conversation';

        const messageNodes = panel.querySelectorAll(
          '[data-test-id*="message"], [class*="message"], article, [role="article"], .ck-content, p'
        );
        const messages = [];
        messageNodes.forEach((node) => {
          const raw = stripSignatureAndQuotes(node.innerText || node.textContent || '');
          const body = short(raw, 320);
          if (!body || body.length < 12 || isNoise(body)) return;
          if (body === subject) return;
          messages.push({
            from: 'panel',
            body,
            at: '',
          });
        });

        // Fallback: chunk panel text into rough messages
        if (!messages.length) {
          const chunk = short(stripSignatureAndQuotes(panelText), 400);
          if (chunk) messages.push({ from: 'panel', body: chunk, at: '' });
        }

        const uniqueMsgs = [];
        const seen = new Set();
        for (const m of messages.slice(-10)) {
          const key = m.body.slice(0, 80);
          if (seen.has(key)) continue;
          seen.add(key);
          uniqueMsgs.push(m);
        }

        results.push({
          id: `dom-panel-${subject.slice(0, 40)}`,
          subject,
          state: 'open',
          updatedAt: '',
          createdAt: '',
          waitingOn: '—',
          preview: uniqueMsgs[0]?.body || '',
          latestMessage: uniqueMsgs[uniqueMsgs.length - 1]?.body || '',
          messages: uniqueMsgs,
          participants: extractParticipantsFromText(panelText),
          source: 'dom-panel',
        });
      }
    }

    // Deduplicate DOM results by subject, prefer richer preview/thread
    const bySubject = new Map();
    for (const item of results) {
      const key = item.subject.toLowerCase().slice(0, 48);
      const prev = bySubject.get(key);
      const score = (x) =>
        (x.messages?.length || 0) * 10 +
        (x.preview || '').length +
        (x.latestMessage || '').length;
      if (!prev || score(item) > score(prev)) {
        bySubject.set(key, item);
      }
    }
    return [...bySubject.values()].slice(0, 10);
  }

  function extractParticipantsFromText(text) {
    const out = [];
    if (/goglobal|go.?global|גוגלובל/i.test(text)) out.push('GoGlobal');
    if (/travco/i.test(text)) out.push('Travco');
    if (/hotelbeds/i.test(text)) out.push('Hotelbeds');
    if (/expedia|אקספידיה/i.test(text)) out.push('Expedia');
    return out;
  }

  function scrapeInternalNotesFromDom() {
    const notes = [];
    const candidates = document.querySelectorAll(
      [
        '[data-test-id*="internal"]',
        '[data-testid*="internal"]',
        '[class*="internal-note"]',
        '[class*="InternalNote"]',
        '[aria-label*="Internal note" i]',
        'article',
        '[role="article"]',
      ].join(',')
    );

    for (const node of candidates) {
      const text = cleanText(node.innerText || node.textContent || '');
      if (!text || text.length < 12 || text.length > 600) continue;
      const isInternal =
        /internal note|הערה פנימית|private/i.test(text) ||
        node.matches('[data-test-id*="internal"], [class*="internal-note" i]');
      // Also accept Hebrew ops notes that look like agent status lines
      const looksLikeOpsNote =
        /(גוגלובל|travco|להתקשר למלון|אין אפשרות לזיכוי|מסרב|עדכנו|חזרו)/i.test(text) &&
        !/public reply|customer/i.test(text);
      if (!isInternal && !looksLikeOpsNote) continue;

      const lines = text
        .split('\n')
        .map((l) => cleanText(l))
        .filter(Boolean);
      // Drop chrome labels
      const body = short(
        lines
          .filter(
            (l) =>
              !/^(internal note|הערה פנימית|public reply|via|with info)$/i.test(l) &&
              !/^\d{1,2}:\d{2}/.test(l)
          )
          .join(' ')
          .replace(/^internal note\s*/i, ''),
        320
      );
      if (!body || body.length < 12 || isNoise(body)) continue;

      const authorGuess =
        lines.find((l) => /^(עומרי|דוד|אמה|נריה|Omri|David|Emma)\b/i.test(l)) ||
        '';
      notes.push({
        author: authorGuess || 'Agent',
        createdAt: '',
        body,
      });
    }

    // Dedup by body prefix
    const uniq = [];
    const seen = new Set();
    for (const n of notes) {
      const k = n.body.slice(0, 50);
      if (seen.has(k)) continue;
      seen.add(k);
      uniq.push(n);
    }
    return uniq.slice(-8);
  }

  function mergeSideConversations(apiSides, domSides) {
    const merged = [...apiSides];

    for (const dom of domSides) {
      const key = dom.subject.toLowerCase();
      const existing = merged.find(
        (s) =>
          s.subject.toLowerCase() === key ||
          s.subject.toLowerCase().includes(key.slice(0, 24)) ||
          key.includes(s.subject.toLowerCase().slice(0, 24))
      );

      if (!existing) {
        merged.push(dom);
        continue;
      }

      // Prefer richer message threads
      if ((dom.messages?.length || 0) > (existing.messages?.length || 0)) {
        existing.messages = dom.messages;
      } else if (dom.messages?.length) {
        const seen = new Set((existing.messages || []).map((m) => m.body.slice(0, 60)));
        for (const m of dom.messages) {
          const k = m.body.slice(0, 60);
          if (!seen.has(k)) {
            existing.messages = [...(existing.messages || []), m];
            seen.add(k);
          }
        }
      }

      if (!existing.latestMessage && dom.latestMessage) {
        existing.latestMessage = dom.latestMessage;
      } else if (
        dom.latestMessage &&
        dom.latestMessage.length > (existing.latestMessage || '').length
      ) {
        existing.latestMessage = dom.latestMessage;
      }

      if (!existing.preview && dom.preview) existing.preview = dom.preview;
      else if (dom.preview && dom.preview.length > (existing.preview || '').length) {
        existing.preview = dom.preview;
      }
      // If DOM has a concrete vendor reply preview and API latest is empty/weak, promote it
      if (
        dom.preview &&
        /hotel replied|unfortunately|no free cancellation|no refund|אין אפשרות/i.test(
          dom.preview
        )
      ) {
        existing.preview = dom.preview;
        if (
          !existing.latestMessage ||
          existing.latestMessage.length < dom.preview.length
        ) {
          existing.latestMessage = dom.preview;
        }
        const already = (existing.messages || []).some(
          (m) => (m.body || '').slice(0, 40) === dom.preview.slice(0, 40)
        );
        if (!already) {
          existing.messages = [
            ...(existing.messages || []),
            { from: 'Participant', body: dom.preview, at: '' },
          ];
        }
      }
      if (dom.participants?.length) {
        existing.participants = unique([
          ...(existing.participants || []),
          ...dom.participants,
        ]);
      }
      if (dom.unread) existing.unread = true;
      existing.source = `${existing.source || 'api'}+${dom.source || 'dom'}`;
    }

    return merged.slice(0, 10);
  }

  function buildCleanTicketPayload(bundle) {
    const {
      ticket,
      custom,
      ticketFields: bundleFields,
      compiledTicketHistory: bundleHistory,
      comments,
      sideConversations = [],
      reopenSignals = [],
    } = bundle;
    const subject = cleanText(ticket.raw_subject || ticket.subject || '');

    const customerComments = comments.filter(
      (c) => c.isRequester || isCustomerComment(c)
    );
    const agentPublic = comments.filter(
      (c) => c.public && (isAgentUser(c) || (!c.isRequester && !isCustomerComment(c)))
    );
    const internalNotes = comments.filter((c) => !c.public);

    const latestCustomer =
      [...customerComments].reverse().find((c) => c.body) ||
      [...comments].reverse().find((c) => c.public && c.body) ||
      null;

    const earlierCustomer = customerComments
      .filter((c) => !latestCustomer || c.id !== latestCustomer.id)
      .slice(-4)
      .map((c) => ({
        author: c.author,
        createdAt: c.createdAt,
        body: short(c.body, 220),
      }));

    // Keep broader agent follow-up history (not just last 5)
    const agentActions = agentPublic.slice(-12).map((c) => ({
      author: c.author,
      createdAt: c.createdAt,
      body: short(c.body, 180),
    }));

    // Chronological internal notes (oldest → newest), keep enough body for hard facts
    const internalContext = internalNotes
      .filter(
        (c) =>
          !/מספר הזמנה:\s*\d|תיאור הפנייה|פעולות שבוצעו|מה נדרש לבצע|סטטוס ופעולות|הסבר פיננסי:/.test(
            c.body
          )
      )
      .slice(-12)
      .map((c) => ({
        author: c.author,
        createdAt: c.createdAt,
        body: short(c.body, 320),
      }));

    // DOM backup: scrape visible private/internal notes if API missed recent ones
    const domInternals = scrapeInternalNotesFromDom();
    for (const note of domInternals) {
      const already = internalContext.some(
        (n) =>
          (n.body || '').slice(0, 40) === (note.body || '').slice(0, 40) ||
          (note.body || '').includes((n.body || '').slice(0, 30))
      );
      if (!already && note.body) {
        internalContext.push(note);
      }
    }

    const agentsInvolved = unique(
      [...agentPublic, ...internalNotes]
        .filter((c) => isAgentUser(c) || (!c.isRequester && c.author !== 'Unknown'))
        .map((c) => c.author)
    ).slice(0, 8);

    const timeline = [
      ...comments.map((c) => ({
        at: c.createdAt,
        type: c.public
          ? c.isRequester || isCustomerComment(c)
            ? 'customer'
            : 'agent_email'
          : 'internal_note',
        channel: c.public ? 'email/comment' : 'internal',
        author: c.author,
        summary: short(c.body, 160),
        ts: Date.parse(c.createdAt || '') || 0,
      })),
      ...sideConversations.flatMap((s) => {
        const msgEvents = (s.messages || []).map((m) => ({
          at: m.at || s.updatedAt || s.createdAt,
          type: 'side_conversation',
          channel: 'side_conversation',
          author: m.from || (s.participants || []).join(', ') || 'vendor',
          summary: short(`${s.subject}: ${m.body}`, 180),
          ts: Date.parse(m.at || s.updatedAt || s.createdAt || '') || 0,
        }));
        if (msgEvents.length) return msgEvents;
        return [
          {
            at: s.updatedAt || s.createdAt,
            type: 'side_conversation',
            channel: 'side_conversation',
            author: (s.participants || []).join(', ') || 'side',
            summary: short(
              `${s.subject} [${s.state}] ${s.latestMessage || s.preview || ''}`,
              180
            ),
            ts: Date.parse(s.updatedAt || s.createdAt || '') || 0,
          },
        ];
      }),
    ]
      .sort((a, b) => a.ts - b.ts)
      .slice(-24)
      .map(({ at, type, channel, author, summary }) => ({
        at,
        type,
        channel,
        author,
        summary,
      }));

    const ticketFields =
      bundleFields && typeof bundleFields === 'object'
        ? bundleFields
        : buildTicketFieldsPayload(custom, scrapeTicketFieldsFromDom());

    const orderHint =
      ticketFields?.reservationId ||
      normalizeReservationIdValue(
        findInCustom(custom, [/^reservation\s*id$/i, /reservation\s*id/i, /מספר הזמנה/i]) ||
          ''
      ) ||
      '';

    const vendorHint =
      findInCustom(custom, [/supplier/i, /hotel/i, /vendor/i, /property/i, /ספק/, /מלון/]) ||
      '';

    // Ensure reservationId mirrors orderHint when missing
    if (ticketFields && !ticketFields.reservationId && orderHint) {
      ticketFields.reservationId = orderHint;
    }

    const compiledTicketHistory =
      bundleHistory ||
      compileTicketHistory(
        { ticket, comments, sideConversations, custom },
        ticketFields
      );

    return {
      id: ticket.id,
      subject,
      status: ticket.status || '',
      priority: ticket.priority || '',
      tags: ticket.tags || [],
      orderHint,
      reservationId: ticketFields?.reservationId || orderHint || '',
      vendorHint,
      customFields: custom,
      ticketFields,
      compiledTicketHistory,
      agentsInvolved,
      reopenSignals,
      timeline,
      sideConversations,
          latestCustomerMessage: latestCustomer
        ? {
            author: latestCustomer.author,
            createdAt: latestCustomer.createdAt,
            body: short(latestCustomer.body, 900),
          }
        : null,
      earlierCustomerMessages: earlierCustomer,
      agentActions,
      internalNotesContext: internalContext,
      comments: comments.map((c) => ({
        author: c.author,
        role: c.role,
        public: c.public,
        createdAt: c.createdAt,
        body: short(c.body, 200),
        isRequester: c.isRequester,
      })),
    };
  }

  function findInCustom(custom, patterns) {
    for (const [label, value] of Object.entries(custom)) {
      if (patterns.some((re) => re.test(label)) && !isNoise(value)) {
        return short(value, 80);
      }
    }
    return '';
  }

  function extractOrderDigits(subject, custom, comments) {
    const fromCustom = findInCustom(custom, [
      /order/i,
      /booking/i,
      /confirmation/i,
      /הזמנה/,
      /reference/i,
    ]);
    const blob = [fromCustom, subject, ...comments.map((c) => c.body)].join('\n');
    return (
      (blob.match(/\b([A-Z0-9]{3,5}-[A-Z0-9]{3,5})\b/) || [])[1] ||
      (blob.match(/\b(\d{6,})\b/) || [])[1] ||
      '—'
    );
  }

  function extractSupplierClean(custom, comments) {
    const fromCustom = findInCustom(custom, [
      /supplier/i,
      /hotel/i,
      /vendor/i,
      /property/i,
      /ספק/,
      /מלון/,
    ]);
    if (fromCustom) return fromCustom;
    const blob = comments.map((c) => c.body).join('\n');
    const hotel = blob.match(
      /\b([A-Z][\w'&. -]{2,50}(?:hotel|resort|villa|apartments|inn|spa)[\w'&. -]{0,40})/i
    );
    return hotel ? short(hotel[1], 70) : '—';
  }

  function firstName(fullName) {
    const name = cleanText(fullName || '');
    if (!name || /^unknown$/i.test(name) || /^agent$/i.test(name)) return '';
    // Prefer Hebrew/Latin person names; drop emails
    if (name.includes('@')) return '';
    const first = name.split(/\s+/)[0].replace(/:$/, '');
    if (!first || first === 'צוות') return '';
    return first;
  }

  function pickAgentName(payload) {
    const candidates = [
      [...(payload.internalNotesContext || [])].reverse()[0]?.author,
      [...(payload.agentActions || [])].reverse()[0]?.author,
      ...(payload.agentsInvolved || []),
      ...[...(payload.timeline || [])]
        .reverse()
        .filter(
          (e) =>
            e.type === 'internal_note' ||
            e.type === 'agent_email' ||
            e.channel === 'email/comment' ||
            e.channel === 'internal'
        )
        .map((e) => e.author),
    ];
    for (const c of candidates) {
      const n = firstName(c);
      if (n) return n;
    }
    return 'עומרי';
  }

  function buildCaseAbbrev(subject = '', tags = [], payload = null) {
    const fieldsBlob = [
      payload?.ticketFields?.summaryLine,
      payload?.ticketFields?.ticketTopic,
      payload?.ticketFields?.bookingModification,
      payload?.ticketFields?.nameModification,
      ...(payload?.ticketFields?.topicValues || []),
    ]
      .filter(Boolean)
      .join(' ');

    if (/name modification|name change|שינוי שם/i.test(fieldsBlob)) {
      return 'שינוי שם';
    }
    if (/booking modification/i.test(fieldsBlob) && /name/i.test(fieldsBlob)) {
      return 'שינוי שם';
    }
    if (/upgrade|שדרוג/i.test(fieldsBlob)) return 'שדרוג חדר';
    if (/cancel/i.test(fieldsBlob)) return 'ביטול';

    const extra = payload
      ? [
          fieldsBlob,
          ...(payload.internalNotesContext || []).map((n) => n.body),
          ...(payload.sideConversations || []).flatMap((s) => [
            s.preview,
            s.latestMessage,
            ...(s.messages || []).map((m) => m.body),
          ]),
        ].join(' ')
      : '';
    const blob = `${subject} ${(tags || []).join(' ')} ${extra}`;
    if (/amend(?:ed|ment)?|name change|guest name|correct names?|שינוי שם|שינוי השם/i.test(blob)) {
      return 'שינוי שם';
    }
    if (/upgrade|שדרוג|junior suite|complimentary upgrade/i.test(blob)) {
      return 'שדרוג חדר';
    }
    const lower = blob.toLowerCase();
    const bits = [];
    if (/reconfirm|reconfirmation|ריקו/.test(lower)) bits.push('ריקו');
    if (/late arrival|לייט|הגעה מאוחרת/.test(lower)) bits.push('לייט');
    if (/cancel|cancellation|ביטול/.test(lower)) bits.push('ביטול');
    if (/refund|זיכוי|החזר|no free cancellation|non-?refundable/.test(lower)) {
      bits.push('זיכוי');
    }
    if (/amend|שינוי|modify/.test(lower)) bits.push('שינוי');
    if (bits.includes('ביטול') && bits.includes('זיכוי')) return 'ביטול/זיכוי';
    return bits.length ? unique(bits).join('+') : 'כללי';
  }

  function evidenceFromPayload(payload) {
    const notes = (payload.internalNotesContext || []).map((n) => n.body || '').join('\n');
    const sideText = (payload.sideConversations || [])
      .map((s) =>
        [s.preview, s.latestMessage, ...(s.messages || []).map((m) => m.body)].join(' ')
      )
      .join('\n');
    return { notes, sideText, all: `${notes}\n${sideText}` };
  }

  function hebrewRoomType(englishMatch) {
    const lower = String(englishMatch || '').toLowerCase();
    if (/junior\s*suite/.test(lower)) return "ג'וניור סוויטה";
    if (/executive\s*suite/.test(lower)) return 'אקזקיוטיב סוויטה';
    if (/family/.test(lower)) return 'חדר משפחתי';
    if (/deluxe/.test(lower)) return 'דלקס';
    if (/superior/.test(lower)) return 'סופיריור';
    if (/suite/.test(lower)) return 'סוויטה';
    return String(englishMatch || '').trim() || 'המבוקש';
  }

  function synthesizeLatestActionLine(payload) {
    const { notes, sideText, all } = evidenceFromPayload(payload);
    const priority = `${notes}\n${sideText}`;
    const vendor = /intlservice|intl/i.test(all)
      ? 'Intlservice'
      : /expedia|אקספידיה/i.test(all)
        ? 'אקספידיה'
        : /goglobal|גוגלובל/i.test(all)
          ? 'גוגלובל'
          : /travco/i.test(all)
            ? 'Travco'
            : 'הספק';

    if (
      /amend(?:ed|ment)?|name change|guest name|correct names?|שינוי שם/i.test(priority) &&
      /success|successfully|confirmed|בוצע|אישר/i.test(priority)
    ) {
      if (/המלון (?:כבר )?אישר|hotel (?:already )?approv/i.test(priority)) {
        return 'הספק עדכן ששינוי השם בוצע בהצלחה בהתאם לבקשה (המלון כבר אישר)';
      }
      return 'הספק עדכן ששינוי השם בוצע בהצלחה בהתאם לבקשה';
    }

    if (
      /complimentary\s+upgrade|confirm(?:ed|s)?\b.{0,80}upgrade|can confirm.{0,80}upgrade|upgrade to/i.test(
        priority
      )
    ) {
      const roomMatch = priority.match(
        /\b((?:junior|executive|family|deluxe|superior)?\s*suite|deluxe\s+room|superior\s+room|family\s+room)\b/i
      );
      const roomHe = hebrewRoomType(roomMatch?.[1] || 'Junior Suite');
      return `הספק אישר שדרוג ללא עלות (complimentary upgrade) לחדר ${roomHe}`;
    }

    if (
      /\bi can confirm\b|\bwe (?:can )?confirm\b|\bconfirmed\b|\bsuccessfully\b|אישר|אושר/i.test(
        priority
      ) &&
      !/no free cancellation|no refund|מסרב לביטול/i.test(priority)
    ) {
      return `${vendor} אישרו את הבקשה לפי העדכון האחרון בשיחה הצדדית`;
    }

    if (
      /still (working|looking|processing)|working on|will (update|get back)|עדיין מטפלים|יחזרו עם עדכון/i.test(
        priority
      )
    ) {
      return `${vendor} עדכנו שהם עדיין מטפלים בבקשה ויחזרו עם עדכון בהקדם`;
    }

    // Cancellation rejection ONLY if cancel/refund words exist in THIS payload
    if (
      /cancel|cancellation|refund|ביטול|זיכוי/i.test(priority) &&
      /no free cancellation|no refund|non-?refundable|unfortunately.{0,80}(cancel|refund)|מסרב|אין אפשרות לזיכוי/i.test(
        priority
      )
    ) {
      return `${vendor} חזרו ועדכנו שהמלון מסרב לביטול בחינם ואין אפשרות לזיכוי`;
    }

    if (
      /informed the hotel|notified the hotel|advised the hotel|מסרנו למלון|עדכנו את המלון|arrival time/i.test(
        priority
      )
    ) {
      return 'הספק עדכן שעדכן את המלון על שעת ההגעה, אך המלון עדיין לא החזיר תשובה';
    }

    const latestNote = [...(payload.internalNotesContext || [])].reverse()[0];
    if (latestNote?.body) {
      let body = String(latestNote.body)
        .replace(/\s*להתקשר(?:\s+ישירות)?\s+למלון.*$/u, '')
        .trim();
      if (
        /מסרב לביטול|אין אפשרות לזיכוי/i.test(body) &&
        !/cancel|cancellation|refund|ביטול/i.test(priority)
      ) {
        body = '';
      }
      if (body.length >= 12 && body.length <= 110) return body;
    }

    const latestSide = [...(payload.sideConversations || [])]
      .reverse()
      .map((s) => s.latestMessage || s.preview || '')
      .find((t) => String(t).trim().length > 24);
    if (latestSide) {
      if (/amend|name/i.test(latestSide) && /success/i.test(latestSide)) {
        return 'הספק עדכן ששינוי השם בוצע בהצלחה בהתאם לבקשה';
      }
      if (/confirm/i.test(latestSide)) {
        return 'הספק אישר את הבקשה לפי המייל האחרון בשיחה הצדדית';
      }
      return `עדכון אחרון מהספק: ${String(latestSide).replace(/\s+/g, ' ').trim()}`.slice(
        0,
        110
      );
    }

    return 'אין עדכון ספק מספיק ברור — לבדוק את השיחה הצדדית';
  }

  function synthesizeNextMicro(payload) {
    const { notes, sideText } = evidenceFromPayload(payload);
    const priority = `${notes}\n${sideText}`;

    if (
      /amend(?:ed|ment)?|name change|guest name|שינוי שם/i.test(priority) ||
      (/success|successfully|confirmed|אישר|אושר/i.test(priority) &&
        !/no free cancellation|no refund|מסרב לביטול/i.test(priority))
    ) {
      return 'לעדכן את הלקוח ולסגור טיקט';
    }

    if (
      /complimentary\s+upgrade|confirm(?:ed|s)?\b.{0,80}upgrade|can confirm|שדרוג/i.test(
        priority
      )
    ) {
      return 'לעדכן את האורח ולסגור טיקט';
    }

    if (
      /still (working|looking|processing)|working on|will (update|get back)|עדיין מטפלים|יחזרו עם עדכון/i.test(
        priority
      ) &&
      !/no free cancellation|no refund|מסרב|אין אפשרות לזיכוי/i.test(priority) &&
      !/להתקשר(?:\s+ישירות)?\s+למלון/i.test(notes)
    ) {
      return 'לעקוב';
    }

    if (
      /cancel|cancellation|refund|ביטול|זיכוי/i.test(priority) &&
      (/להתקשר(?:\s+ישירות)?\s+למלון|call(?:\s+the)?\s+hotel/i.test(notes) ||
        /no free cancellation|no refund|אין אפשרות לזיכוי|מסרב/i.test(priority))
    ) {
      return 'להתקשר ישירות למלון לניסיון אישור זיכוי';
    }

    if (
      /informed the hotel|notified the hotel|מסרנו למלון|עדכנו את המלון|arrival time/i.test(
        priority
      )
    ) {
      return 'לעקוב מול המלון/ספק לקבלת אישור סופי';
    }

    return 'לעקוב';
  }

  function requestGroqSummary(ticketData, model) {
    console.info('[Zensnap] sendMessage ZSNAP_SUMMARIZE_TICKET…', {
      historyLen: ticketData?.compiledTicketHistory?.length,
      model: model || 'groq',
    });

    return new Promise((resolve, reject) => {
      let settled = false;
      let ticks = 0;
      const finish = (fn, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(hardTimeout);
        clearInterval(progressTimer);
        fn(value);
      };

      const hardTimeout = setTimeout(() => {
        finish(reject, new Error('Groq timed out (90s). Check network / API key.'));
      }, 90000);

      const progressTimer = setInterval(() => {
        ticks += 1;
        if (ticks === 1) {
          showToast('Groq is running…', 'ok');
        } else if (ticks === 3) {
          showToast('Still waiting for Groq…', 'ok');
        }
      }, 12000);

      try {
        chrome.runtime.sendMessage(
          { type: 'ZSNAP_SUMMARIZE_TICKET', ticketData, model },
          (response) => {
            const err = chrome.runtime?.lastError;
            if (err) {
              finish(reject, new Error(err.message || 'Extension message failed'));
              return;
            }
            if (!response) {
              finish(
                reject,
                new Error('Empty response from background (channel closed early?)')
              );
              return;
            }
            if (!response.ok) {
              finish(reject, new Error(response.error || 'Groq summarize failed'));
              return;
            }
            if (!response.summary) {
              finish(reject, new Error('Groq returned an empty summary'));
              return;
            }
            finish(resolve, {
              summary: response.summary,
              mode: response.mode || 'groq',
            });
          }
        );
      } catch (error) {
        finish(reject, error);
      }
    });
  }

  function isVisible(el) {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 20 && rect.height > 16;
  }

  function findInternalNoteComposer() {
    const preferred = [
      '[aria-label="Internal note composer"]',
      '[aria-label*="Internal note" i]',
      '[data-test-id="omni-composer-text-area"] .ck-editor__editable[contenteditable="true"]',
      '[data-test-id="composer-text-field"] .ck-editor__editable[contenteditable="true"]',
      '.ck-editor__editable.ck-focused[contenteditable="true"]',
      '.ck-editor__editable[contenteditable="true"]',
      'div[contenteditable="true"][role="textbox"]',
    ];

    for (const selector of preferred) {
      const nodes = [...document.querySelectorAll(selector)].filter(
        (el) => isVisible(el) && !el.closest('#zensnap-floating-bar')
      );
      if (!nodes.length) continue;
      nodes.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom);
      return nodes[0];
    }
    return null;
  }

  async function ensureInternalNoteMode() {
    const triggers = [
      ...document.querySelectorAll(
        'button, [role="button"], [data-test-id*="composer"] button, [data-test-id*="channel"]'
      ),
    ].filter((el) => {
      const text = cleanText(el.textContent || '');
      return (
        isVisible(el) &&
        text.length < 40 &&
        (/internal note/i.test(text) || /public reply/i.test(text) || /הערה פנימית/.test(text))
      );
    });

    const alreadyInternal = triggers.find((el) => /internal note|הערה פנימית/i.test(el.textContent));
    if (alreadyInternal && /internal note|הערה פנימית/i.test(alreadyInternal.textContent)) {
      // Might already be selected; still try open menu if Public reply is showing
      if (/public reply/i.test(alreadyInternal.textContent)) {
        /* continue */
      } else {
        return true;
      }
    }

    const channelButton = triggers.find((el) =>
      /public reply|internal note|הערה פנימית/i.test(el.textContent || '')
    );
    if (!channelButton) return false;

    if (/internal note|הערה פנימית/i.test(channelButton.textContent || '')) {
      return true;
    }

    channelButton.click();
    await new Promise((r) => setTimeout(r, 180));

    const option = [...document.querySelectorAll('[role="option"], [role="menuitem"], button, li')]
      .find((el) => /internal note|הערה פנימית/i.test(cleanText(el.textContent || '')));

    if (option) {
      option.click();
      await new Promise((r) => setTimeout(r, 180));
      return true;
    }
    return false;
  }

  function mount() {
    const existing = document.getElementById(ROOT_ID);
    if (existing && window.__ZENSNA_VERSION === SCRIPT_VERSION) {
      return true;
    }
    if (existing) existing.remove();
    document.getElementById('zensnap-toast')?.remove();
    window.__ZENSNA_VERSION = SCRIPT_VERSION;

    if (!isLikelyZendesk()) return false;

    const host = document.body || document.documentElement;
    if (!host) return false;

    let lastSnapshot = null;
    let lastTicketData = null;
    let lastTicketLog = '';
    let lastSummaryText = '';
    let dragging = false;
    let offsetX = 0;
    let offsetY = 0;
    let busy = false;

    const root = document.createElement('div');
    root.id = ROOT_ID;
    root.className = 'zs-bar';
    root.dataset.version = SCRIPT_VERSION;
    root.innerHTML = `
      <button type="button" class="zs-bar__handle" title="Drag" aria-label="Drag Zensnap bar">⋮⋮</button>
      <span class="zs-bar__logo" title="Zensnap" aria-hidden="true">V</span>
      <button type="button" class="zs-bar__btn zs-bar__btn--status" data-action="setup">
        <span class="zs-bar__dot">●</span> Setup
      </button>
      <button type="button" class="zs-bar__btn zs-bar__btn--primary" data-action="summarize" title="Summarize ticket into Internal note">
        <span class="zs-bar__spark">✦</span> Summary
      </button>
      <button type="button" class="zs-bar__btn zs-bar__btn--good" data-action="rate-good" title="Good summary — learn from this" disabled>
        Good
      </button>
      <button type="button" class="zs-bar__btn zs-bar__btn--bad" data-action="rate-bad" title="Bad summary — avoid this style" disabled>
        Bad
      </button>
      <button type="button" class="zs-bar__btn zs-bar__btn--learn" data-action="save-correction" title="Save your edited note as a learning example">
        Save Correction
      </button>
      <button type="button" class="zs-bar__btn zs-bar__btn--ghost" data-action="undo" disabled>
        Undo
      </button>
    `;

    host.appendChild(root);
    console.info('[Zensnap] bar mounted', SCRIPT_VERSION);

    const handle = root.querySelector('.zs-bar__handle');
    const summarizeBtn = root.querySelector('[data-action="summarize"]');
    const goodBtn = root.querySelector('[data-action="rate-good"]');
    const badBtn = root.querySelector('[data-action="rate-bad"]');
    const saveCorrectionBtn = root.querySelector('[data-action="save-correction"]');
    const undoBtn = root.querySelector('[data-action="undo"]');
    const setupBtn = root.querySelector('[data-action="setup"]');

    function setRatingEnabled(enabled) {
      goodBtn.disabled = !enabled;
      badBtn.disabled = !enabled;
    }

    function readComposer(el) {
      if (!el) return '';
      if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') return el.value;
      return el.innerText || el.textContent || '';
    }

    function nativeSetValue(el, value) {
      const proto =
        el.tagName === 'TEXTAREA'
          ? window.HTMLTextAreaElement.prototype
          : window.HTMLInputElement.prototype;
      const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
      descriptor?.set?.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function escapeHtml(text) {
      return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    function normalizeSummaryLines(value) {
      return String(value || '')
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n')
        .split('\n')
        .map((line) => line.replace(/\u00a0/g, ' ').replace(/\s+$/g, ''));
    }

    function toRtlParagraphHtml(value) {
      return normalizeSummaryLines(value)
        .map((line) => {
          const safe = escapeHtml(line);
          if (!safe) return '<p dir="rtl"><br></p>';
          return `<p dir="rtl">${safe}</p>`;
        })
        .join('');
    }

    function resolveEditable(el) {
      if (!el) return null;
      if (el.classList?.contains('ck-editor__editable')) return el;
      return (
        el.querySelector?.('.ck-editor__editable') ||
        el.closest?.('.ck-editor__editable') ||
        el
      );
    }

    function writeViaExecCommand(el, value) {
      const editable = resolveEditable(el) || el;
      editable.focus();
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(editable);
      selection.removeAllRanges();
      selection.addRange(range);
      // insertText preserves newlines poorly in contenteditable — prefer HTML path
      const ok = document.execCommand('insertHTML', false, toRtlParagraphHtml(value));
      if (ok) return true;
      document.execCommand('selectAll', false);
      return document.execCommand('insertText', false, normalizeSummaryLines(value).join('\n'));
    }

    async function copyText(value) {
      try {
        await navigator.clipboard.writeText(value);
        return true;
      } catch {
        const ta = document.createElement('textarea');
        ta.value = value;
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        return ok;
      }
    }

    function getCkEditor(el) {
      if (!el) return null;
      const editable = resolveEditable(el);
      if (editable?.ckeditorInstance) return editable.ckeditorInstance;
      if (el.ckeditorInstance) return el.ckeditorInstance;

      let node = editable || el;
      for (let i = 0; i < 6 && node; i += 1) {
        if (node.ckeditorInstance) return node.ckeditorInstance;
        node = node.parentElement;
      }

      for (const nodeEl of document.querySelectorAll('.ck-editor__editable')) {
        if (
          nodeEl.ckeditorInstance &&
          (nodeEl === el || nodeEl.contains(el) || el.contains?.(nodeEl))
        ) {
          return nodeEl.ckeditorInstance;
        }
      }
      return null;
    }

    function noteMarker(value) {
      return (
        normalizeSummaryLines(value)
          .map((l) => l.trim())
          .find(Boolean) || String(value || '').slice(0, 24)
      );
    }

    function verifyWritten(el, marker) {
      if (!el) return false;
      const visible = String(el.innerText || el.textContent || '')
        .replace(/\u00a0/g, ' ')
        .trim();
      if (!marker) return visible.length > 0;
      // Prefer visible DOM — getData can report text while the view stays blank
      if (visible.includes(marker)) return true;
      const editor = getCkEditor(el);
      if (editor?.getData) {
        const data = cleanText(editor.getData());
        if (data.includes(marker) && visible.length === 0) {
          console.warn('[Zensnap] getData has text but visible DOM is empty');
          return false;
        }
        return data.includes(marker) && visible.includes(marker.slice(0, Math.min(8, marker.length)));
      }
      return false;
    }

    async function writeViaCkEditor(el, value) {
      const editable = resolveEditable(el) || el;
      const editor = getCkEditor(editable);
      if (!editor) {
        console.warn('[Zensnap] no ckeditorInstance on composer');
        return false;
      }

      const lines = normalizeSummaryLines(value);
      const marker = noteMarker(value);
      editable.focus();
      editor.focus?.();
      editor.editing?.view?.focus?.();

      if (typeof editor.setData === 'function') {
        console.info('[Zensnap] CKEditor setData paragraphs');
        editor.setData(toRtlParagraphHtml(value));
        try {
          editable.dispatchEvent(new Event('input', { bubbles: true }));
        } catch (_) {
          /* ignore */
        }
        await new Promise((r) => setTimeout(r, 80));
        if (verifyWritten(editable, marker)) return true;
      }

      try {
        if (editor.model?.change) {
          editor.model.change((writer) => {
            const root = editor.model.document.getRoot();
            if (!root) return;
            for (const child of Array.from(root.getChildren())) {
              writer.remove(child);
            }
            for (const line of lines) {
              const paragraph = writer.createElement('paragraph');
              writer.append(paragraph, root);
              if (line) {
                writer.insertText(line, writer.createPositionAt(paragraph, 0));
              }
            }
          });
          await new Promise((r) => setTimeout(r, 80));
          if (verifyWritten(editable, marker)) {
            console.info('[Zensnap] CKEditor model paragraphs OK');
            return true;
          }
        }
      } catch (modelError) {
        console.warn('[Zensnap] model.change failed', modelError);
      }

      return false;
    }

    async function writeViaPaste(el, value) {
      const editable = resolveEditable(el) || el;
      editable.focus();
      editable.setAttribute('dir', 'rtl');

      try {
        const selection = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(editable);
        selection.removeAllRanges();
        selection.addRange(range);
      } catch (_) {
        /* ignore */
      }

      const plain = normalizeSummaryLines(value).join('\n');
      const html = `<div dir="rtl">${toRtlParagraphHtml(value)}</div>`;
      const dt = new DataTransfer();
      dt.setData('text/plain', plain);
      dt.setData('text/html', html);

      let paste;
      try {
        paste = new ClipboardEvent('paste', {
          bubbles: true,
          cancelable: true,
          clipboardData: dt,
        });
      } catch (_) {
        paste = new Event('paste', { bubbles: true, cancelable: true });
      }
      Object.defineProperty(paste, 'clipboardData', {
        configurable: true,
        get: () => dt,
      });

      const prevented = !editable.dispatchEvent(paste);
      console.info('[Zensnap] paste paragraphs dispatched', { prevented });
      await new Promise((r) => setTimeout(r, 80));
      return verifyWritten(editable, noteMarker(value));
    }

    function formatTicketLog(ticketData) {
      if (!ticketData) return '';
      const latest = ticketData.latestCustomerMessage;
      const actions = (ticketData.agentActions || [])
        .map((a) => `- (${a.createdAt || ''}) ${a.author}: ${a.body}`)
        .join('\n');
      const sides = (ticketData.sideConversations || [])
        .map((s) => {
          const thread = (s.messages || [])
            .map((m) => `    · ${m.from}: ${m.body}`)
            .join('\n');
          return `- ${s.subject} [${s.state}] (${s.source || ''})\n  preview: ${s.preview || '—'}\n  latest: ${s.latestMessage || '—'}${thread ? `\n${thread}` : ''}`;
        })
        .join('\n');
      const internals = (ticketData.internalNotesContext || [])
        .map((n) => `- (${n.createdAt || ''}) ${n.author}: ${n.body}`)
        .join('\n');
      const timeline = (ticketData.timeline || [])
        .map((e) => `- [${e.at || ''}] ${e.channel}/${e.type} ${e.author}: ${e.summary}`)
        .join('\n');

      return [
        `Ticket #${ticketData.id || ''}`,
        `Subject: ${ticketData.subject || ''}`,
        `Status: ${ticketData.status || ''}`,
        `Order hint: ${ticketData.orderHint || '—'}`,
        `Vendor hint: ${ticketData.vendorHint || '—'}`,
        `Agents: ${(ticketData.agentsInvolved || []).join(', ') || '—'}`,
        `Reopen signals: ${(ticketData.reopenSignals || []).join(' | ') || '—'}`,
        '',
        'INTERNAL NOTES (chronological):',
        internals || '—',
        '',
        'TIMELINE:',
        timeline || '—',
        '',
        'LATEST CUSTOMER MESSAGE:',
        latest
          ? `(${latest.createdAt || ''}) ${latest.author}: ${latest.body}`
          : '—',
        '',
        'AGENT FOLLOW-UPS:',
        actions || '—',
        '',
        'SIDE CONVERSATIONS:',
        sides || '—',
      ].join('\n');
    }

    function readCurrentNoteText() {
      return new Promise((resolve) => {
        // Prefer local composer first (faster + works even if MAIN world fails)
        const localComposer = findInternalNoteComposer();
        const localText = readComposer(localComposer).trim();

        chrome.runtime.sendMessage({ type: 'ZSNAP_READ_EDITOR' }, (response) => {
          const err = chrome.runtime?.lastError;
          if (err) {
            resolve(localText);
            return;
          }
          const mainText = String(response?.text || '').trim();
          // Prefer the longer non-empty read (edited note may be in either world)
          if (mainText.length >= localText.length && mainText) {
            resolve(mainText);
            return;
          }
          resolve(localText || mainText);
        });
      });
    }

    async function ensureLearnContext() {
      if (lastTicketData && lastTicketLog) return;
      const ticketId = getTicketId();
      if (!ticketId) throw new Error('No ticket open');
      showToast(`Loading ticket #${ticketId} for learning…`);
      const bundle = await fetchTicketBundle(ticketId);
      const ticketData = buildCleanTicketPayload(bundle);
      lastTicketData = ticketData;
      lastTicketLog =
        ticketData.compiledTicketHistory || formatTicketLog(ticketData);
    }

    function saveCorrectionToBackground(correctedText, rating = 'good') {
      return new Promise((resolve, reject) => {
        chrome.runtime.sendMessage(
          {
            type: 'ZSNAP_SAVE_CORRECTION',
            ticketId: lastTicketData?.id || getTicketId(),
            ticketLog: lastTicketLog || formatTicketLog(lastTicketData) || '',
            correctedText,
            originalSummary: lastSummaryText || '',
            rating,
          },
          (response) => {
            const err = chrome.runtime?.lastError;
            if (err) {
              reject(new Error(err.message));
              return;
            }
            if (!response?.ok) {
              reject(new Error(response?.error || 'Failed to save correction'));
              return;
            }
            resolve(response);
          }
        );
      });
    }

    function rateSummaryToBackground(rating) {
      return new Promise(async (resolve, reject) => {
        const noteText = ((await readCurrentNoteText()) || lastSummaryText || '').trim();
        chrome.runtime.sendMessage(
          {
            type: 'ZSNAP_RATE_SUMMARY',
            rating,
            ticketId: lastTicketData?.id || getTicketId(),
            ticketLog: lastTicketLog || formatTicketLog(lastTicketData) || '',
            summaryText: noteText || lastSummaryText || '',
          },
          (response) => {
            const err = chrome.runtime?.lastError;
            if (err) {
              reject(new Error(err.message));
              return;
            }
            if (!response?.ok) {
              reject(new Error(response?.error || 'Failed to save rating'));
              return;
            }
            resolve(response);
          }
        );
      });
    }

    async function captureAndLearn(source, rating = 'good') {
      try {
        await ensureLearnContext();
      } catch (error) {
        showToast(`Could not load ticket: ${error.message}`, 'warn');
        return false;
      }

      const correctedText = (await readCurrentNoteText()).trim();
      if (!correctedText) {
        showToast('Internal note is empty — nothing to learn', 'warn');
        return false;
      }

      try {
        const result = await saveCorrectionToBackground(correctedText, rating);
        console.info('[Zensnap] learned example saved', {
          source,
          rating,
          count: result.count,
          max: result.max,
        });
        const max = result.max || 50;
        const syncNote = result.synced ? ' · shared' : '';
        showToast(`Saved correction (${result.count}/${max} learned${syncNote})`);
        return true;
      } catch (error) {
        console.warn('[Zensnap] save correction failed', error);
        showToast(`Could not save correction: ${error.message}`, 'warn');
        return false;
      }
    }

    async function rateSummary(rating) {
      if (!lastSummaryText || lastSummaryText.trim().length < 8) {
        showToast('Run Summary first, then rate it', 'warn');
        return false;
      }
      try {
        await ensureLearnContext();
      } catch (error) {
        showToast(`Could not load ticket: ${error.message}`, 'warn');
        return false;
      }

      // Prefer current editor text if user already edited; fall back to last summary
      const noteText = ((await readCurrentNoteText()) || lastSummaryText || '').trim();
      if (!noteText) {
        showToast('Nothing to rate', 'warn');
        return false;
      }

      try {
        const result = await rateSummaryToBackground(rating);
        console.info('[Zensnap] summary rated', {
          rating,
          count: result.count,
          good: result.good,
          bad: result.bad,
        });
        if (rating === 'good') {
          showToast(`Marked Good — learning (${result.good || 0} good)`);
        } else {
          showToast(`Marked Bad — will avoid (${result.bad || 0} bad)`);
        }
        setRatingEnabled(false);
        return true;
      } catch (error) {
        console.warn('[Zensnap] rate summary failed', error);
        showToast(`Could not save rating: ${error.message}`, 'warn');
        return false;
      }
    }

    function sendWriteToPage(value) {
      return new Promise((resolve) => {
        try {
          chrome.runtime.sendMessage(
            { type: 'ZSNAP_WRITE_EDITOR', value },
            (response) => {
              const err = chrome.runtime?.lastError;
              if (err) {
                console.warn('[Zensnap] MAIN world write failed', err.message);
                resolve({ ok: false, reason: err.message });
                return;
              }
              resolve(response || { ok: false, reason: 'empty-response' });
            }
          );
        } catch (error) {
          resolve({ ok: false, reason: String(error) });
        }
      });
    }

    async function writeComposer(el, value) {
      if (!el) return false;

      const editable = resolveEditable(el) || el;
      const lines = normalizeSummaryLines(value);
      const plain = lines.join('\n');

      editable.setAttribute('dir', 'rtl');
      editable.style.direction = 'rtl';
      editable.style.textAlign = 'right';

      const marker = noteMarker(plain);
      console.info('[Zensnap] writing into', {
        tag: editable.tagName,
        aria: editable.getAttribute('aria-label'),
        className: editable.className,
        lines: lines.length,
      });

      // Primary path: page MAIN world (can see ckeditorInstance) — paragraph-per-line
      const mainResult = await sendWriteToPage(plain);
      console.info('[Zensnap] MAIN world write', mainResult);
      await new Promise((r) => setTimeout(r, 180));
      if (mainResult?.ok) {
        // Trust MAIN write when it reports ok — do NOT also run paste/exec
        // fallbacks. Those append a second (or fifth) copy of the same note.
        if (verifyWritten(editable, marker)) return true;
        await new Promise((r) => setTimeout(r, 200));
        if (verifyWritten(editable, marker)) return true;
        console.warn(
          '[Zensnap] MAIN write claimed ok but composer still empty — one CKEditor setData retry only',
          mainResult
        );
      }

      if (editable.tagName === 'TEXTAREA' || editable.tagName === 'INPUT') {
        nativeSetValue(editable, plain);
        await new Promise((r) => setTimeout(r, 50));
        return verifyWritten(editable, marker);
      }

      // Single fallback only (replace, never stack multiple writers)
      try {
        if (await writeViaCkEditor(editable, plain)) return true;
      } catch (error) {
        console.warn('[Zensnap] CKEditor write failed', error);
      }

      try {
        if (writeViaExecCommand(editable, plain)) {
          await new Promise((r) => setTimeout(r, 80));
          if (verifyWritten(editable, marker)) return true;
        }
      } catch (error) {
        console.warn('[Zensnap] execCommand write failed', error);
      }

      return false;
    }

    function setStatus(signedIn) {
      setupBtn.classList.toggle('zs-bar__btn--ready', signedIn);
      setupBtn.innerHTML = signedIn
        ? '<span class="zs-bar__dot">●</span> Ready'
        : '<span class="zs-bar__dot">●</span> Setup';
    }

    function refreshAuth() {
      setStatus(true);
    }

    setupBtn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      chrome.runtime.sendMessage({ type: 'ZSNAP_OPEN_POPUP' });
    });

    async function runSummarize() {
      if (busy) return;
      busy = true;
      summarizeBtn.disabled = true;
      const originalLabel = summarizeBtn.innerHTML;
      summarizeBtn.innerHTML = '<span class="zs-bar__spark">✦</span> …';
      showToast('Zensnap: starting summary…');
      console.info('[Zensnap] summarize clicked');

      try {
        // No login gate — go straight to Groq
        const ticketId = getTicketId();
        console.info('[Zensnap] ticket id', ticketId, location.href);
        if (!ticketId) {
          showToast('Could not find ticket ID in the URL', 'warn');
          return;
        }

        showToast(`Fetching data from ticket #${ticketId}…`);

        let summary;
        try {
          const bundle = await fetchTicketBundle(ticketId);
          const modelStore = await storageGet(['zensnap_model']);
          const ticketData = buildCleanTicketPayload(bundle);

          lastTicketData = ticketData;
          lastTicketLog =
            ticketData.compiledTicketHistory || formatTicketLog(ticketData);
          console.info('[Zensnap] clean payload', {
            historyLen: ticketData.compiledTicketHistory?.length,
            historyTail: ticketData.compiledTicketHistory?.slice(-400),
            ticketFields: ticketData.ticketFields?.summaryLine || ticketData.ticketFields?.topicValues,
            reservationId: ticketData.reservationId || ticketData.ticketFields?.reservationId || ticketData.orderHint,
            sides: ticketData.sideConversations?.length,
            internals: ticketData.internalNotesContext?.length,
          });

          try {
            showToast('Sending to Groq…');
            const preferredModel =
              !modelStore.zensnap_model ||
              ['haiku', 'sonnet', 'opus', 'chatgpt', 'chrome-ai', 'ollama'].includes(
                modelStore.zensnap_model
              )
                ? 'groq'
                : modelStore.zensnap_model;
            const result = await requestGroqSummary(ticketData, preferredModel);
            summary = result.summary;
            lastSummaryText = summary;
            console.info('[Zensnap] summary', result.mode, summary.slice(0, 180));
            showToast('Groq summary ready');
          } catch (groqError) {
            console.error('[Zensnap] Groq failed — no template fallback', groqError);
            const msg = String(groqError?.message || groqError);
            showToast(msg.slice(0, 200), 'warn');
            return;
          }
        } catch (apiError) {
          console.error('[Zensnap] API failed', apiError);
          showToast(`API read failed: ${apiError.message}`, 'warn');
          return;
        }

        await ensureInternalNoteMode();
        await new Promise((r) => setTimeout(r, 150));

        const composer = findInternalNoteComposer();
        console.info('[Zensnap] composer', composer);
        // Always allow Save Correction + Good/Bad after a successful summarize
        saveCorrectionBtn.disabled = false;
        setRatingEnabled(true);

        if (!composer) {
          await copyText(summary);
          showToast('Internal note not found — copied, paste with ⌘V', 'warn');
          return;
        }

        lastSnapshot = readComposer(composer);
        undoBtn.disabled = false;

        composer.scrollIntoView({ block: 'center', behavior: 'smooth' });
        composer.click();
        composer.focus();

        const wrote = await writeComposer(composer, summary);
        console.info('[Zensnap] write result', wrote);
        if (wrote) {
          showToast('Summary pasted into Internal note');
        } else {
          await copyText(summary);
          showToast('Paste blocked — copied to clipboard, ⌘V in Internal note', 'warn');
        }
      } catch (error) {
        console.error('[Zensnap] summarize fatal', error);
        showToast(`Zensnap error: ${error?.message || error}`, 'warn');
      } finally {
        busy = false;
        summarizeBtn.disabled = false;
        summarizeBtn.innerHTML = originalLabel;
      }
    }

    summarizeBtn.addEventListener(
      'click',
      (event) => {
        event.preventDefault();
        event.stopPropagation();
        void runSummarize();
      },
      true
    );

    saveCorrectionBtn.addEventListener(
      'click',
      async (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (saveCorrectionBtn.dataset.busy === '1') return;
        saveCorrectionBtn.dataset.busy = '1';
        saveCorrectionBtn.disabled = true;
        const label = saveCorrectionBtn.textContent;
        saveCorrectionBtn.textContent = 'Saving…';
        try {
          await captureAndLearn('save-correction', 'good');
        } finally {
          saveCorrectionBtn.dataset.busy = '0';
          saveCorrectionBtn.disabled = false;
          saveCorrectionBtn.textContent = label || 'Save Correction';
          flash(saveCorrectionBtn);
        }
      },
      true
    );

    async function handleRateClick(btn, rating) {
      if (btn.disabled || btn.dataset.busy === '1') return;
      btn.dataset.busy = '1';
      goodBtn.disabled = true;
      badBtn.disabled = true;
      const label = btn.textContent;
      btn.textContent = '…';
      try {
        const ok = await rateSummary(rating);
        flash(btn);
        if (!ok) setRatingEnabled(Boolean(lastSummaryText));
      } catch (_) {
        setRatingEnabled(Boolean(lastSummaryText));
      } finally {
        btn.dataset.busy = '0';
        btn.textContent = label;
      }
    }

    goodBtn.addEventListener(
      'click',
      (event) => {
        event.preventDefault();
        event.stopPropagation();
        void handleRateClick(goodBtn, 'good');
      },
      true
    );

    badBtn.addEventListener(
      'click',
      (event) => {
        event.preventDefault();
        event.stopPropagation();
        void handleRateClick(badBtn, 'bad');
      },
      true
    );

    undoBtn.addEventListener(
      'click',
      async (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (lastSnapshot === null) return;
        const composer = findInternalNoteComposer();
        if (!composer) {
          showToast('Internal note not found to undo', 'warn');
          return;
        }

        // Learn from the agent-edited note BEFORE restoring the previous snapshot
        await captureAndLearn('undo', 'good');

        const ok = await writeComposer(composer, lastSnapshot);
        lastSnapshot = null;
        undoBtn.disabled = true;
        flash(undoBtn);
        showToast(ok ? 'Undone (+saved for learning)' : 'Undo failed', ok ? 'ok' : 'warn');
      },
      true
    );
    function flash(el) {
      el.classList.add('zs-bar__btn--flash');
      window.setTimeout(() => el.classList.remove('zs-bar__btn--flash'), 350);
    }

    handle.addEventListener('pointerdown', (event) => {
      dragging = true;
      root.classList.add('zs-bar--dragging');
      const rect = root.getBoundingClientRect();
      offsetX = event.clientX - rect.left;
      offsetY = event.clientY - rect.top;
      handle.setPointerCapture(event.pointerId);
    });

    handle.addEventListener('pointermove', (event) => {
      if (!dragging) return;
      const x = Math.min(
        window.innerWidth - root.offsetWidth - 12,
        Math.max(12, event.clientX - offsetX)
      );
      const y = Math.min(
        window.innerHeight - root.offsetHeight - 12,
        Math.max(12, event.clientY - offsetY)
      );
      root.style.left = `${x}px`;
      root.style.bottom = 'auto';
      root.style.top = `${y}px`;
      root.style.transform = 'none';
    });

    handle.addEventListener('pointerup', () => {
      dragging = false;
      root.classList.remove('zs-bar--dragging');
    });

    refreshAuth();
    return true;
  }

  if (mount()) return;

  const observer = new MutationObserver(() => {
    if (mount()) observer.disconnect();
  });

  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });

  window.setTimeout(() => observer.disconnect(), 20000);
})();
