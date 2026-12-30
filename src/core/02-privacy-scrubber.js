  // =========================================================================
  // 2. Privacy Scrubbing Engine (Deterministic PII/Secrets + Custom Terms)
  // =========================================================================

  function buildScrubRules(customRedactions) {
    const rules = [
      // API keys, bearer tokens, JWTs, GitHub/Google/OpenAI/AWS tokens
      { re: /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/g, rep: 'Bearer [REDACTED_TOKEN]' },
      { re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, rep: '[REDACTED_JWT]' },
      { re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g, rep: '[REDACTED_TOKEN]' },
      { re: /\bAIza[0-9A-Za-z\-_]{30,}\b/g, rep: '[REDACTED_API_KEY]' },
      { re: /\bsk-[A-Za-z0-9\-_]{20,}\b/g, rep: '[REDACTED_API_KEY]' },
      { re: /\bAKIA[0-9A-Z]{16}\b/g, rep: '[REDACTED_AWS_KEY]' },
      // Email addresses
      { re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, rep: '[REDACTED_EMAIL]' },
      // Windows / macOS / Linux home directory usernames
      { re: /([A-Za-z]:\\Users\\)([^\\\s"'<>|]+)/gi, rep: '$1[USER]' },
      { re: /(\/(?:Users|home)\/)([^/\s"'<>|]+)/g, rep: '$1[USER]' },
      // Phone numbers (US/intl formats, avoiding plain short numbers/dates)
      { re: /(?<!\d)(?:\+\d{1,3}[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]\d{3}[\s.-]\d{4}(?!\d)/g, rep: '[REDACTED_PHONE]' },
      // IPv4 addresses (excluding common localhost/version-like false positives via boundary)
      { re: /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g, rep: '[REDACTED_IP]' },
    ];

    const customTerms = String(customRedactions || '')
      .split(/[\n,;]+/)
      .map(s => s.trim())
      .filter(s => s.length >= 2);

    for (const term of customTerms) {
      rules.push({
        re: new RegExp(escapeRegExp(term), 'gi'),
        rep: '[REDACTED]',
      });
    }

    return rules;
  }

  function scrubText(str, rules, counter) {
    if (!str) return str;
    let out = String(str);
    for (const { re, rep } of rules) {
      re.lastIndex = 0;
      out = out.replace(re, (...args) => {
        counter.redactions++;
        if (rep.includes('$1')) {
          return rep.replace('$1', args[1] || '');
        }
        return rep;
      });
    }
    return out;
  }

  function scrubHtmlTextOnly(html, rules, counter) {
    if (!html) return html;
    // Scrub only text outside HTML tags so data:image/... base64 URIs and markup attributes stay intact
    return String(html).replace(/(>|^)([^<]+)/g, (match, prefix, text) => {
      return prefix + scrubText(text, rules, counter);
    });
  }

  function applyPrivacyScrub(session, prefs) {
    const rules = buildScrubRules(prefs.customRedactions);
    const counter = { redactions: 0 };
    const stripThoughts = Boolean(prefs.scrubThinking);

    const scrubbedTurns = session.turns.map((turn, idx) => {
      const scrubbedSteps = stripThoughts
        ? []
        : (turn.thoughtSteps || []).map(st => ({
            ...st,
            text: scrubText(st.text, rules, counter),
          }));
      const nextTurn = {
        ...turn,
        html: scrubHtmlTextOnly(turn.html, rules, counter),
        plainText: scrubText(turn.plainText, rules, counter),
        thoughtsHtml: stripThoughts ? '' : scrubHtmlTextOnly(turn.thoughtsHtml, rules, counter),
        thoughtsText: stripThoughts ? '' : scrubText(turn.thoughtsText, rules, counter),
        thoughtsTitle: stripThoughts ? '' : scrubText(turn.thoughtsTitle, rules, counter),
        thoughtsStepCount: stripThoughts ? 0 : turn.thoughtsStepCount,
        toolStepCount: stripThoughts ? 0 : (turn.toolStepCount || 0),
        thoughtStepCount: stripThoughts ? 0 : (turn.thoughtStepCount || 0),
        estimatedToolRounds: stripThoughts ? 0 : (turn.estimatedToolRounds || 0),
        thoughtSteps: scrubbedSteps,
        elicitationLabels: (turn.elicitationLabels || []).map(lbl => scrubText(lbl, rules, counter)),
        files: (turn.files || []).map(f => ({
          name: scrubText(f.name, rules, counter),
          meta: f.meta,
        })),
        images: (turn.images || []).map(img => ({
          ...img,
          alt: scrubText(img.alt, rules, counter),
        })),
      };
      if (typeof computeTurnAuditMetrics === 'function') {
        Object.assign(nextTurn, computeTurnAuditMetrics(nextTurn, idx + 1));
      }
      return nextTurn;
    });

    const userTurns = scrubbedTurns.filter(t => t.role === 'user').length;
    const modelTurns = scrubbedTurns.filter(t => t.role !== 'user').length;
    const thinkingPanels = scrubbedTurns.filter(t => Boolean(t.thoughtsText)).length;
    const embeddedImages = scrubbedTurns.reduce(
      (sum, t) => sum + ((t.images ? t.images.length : 0) + ((t.html || '').match(/<figure class="inline-figure">/g) || []).length),
      0
    );
    const attachedFiles = scrubbedTurns.reduce((sum, t) => sum + (t.files ? t.files.length : 0), 0);

    return {
      session: {
        ...session,
        title: scrubText(session.title, rules, counter),
        conversationId: '',
        modelLabel: scrubText(session.modelLabel || '', rules, counter),
        sourceUrl: prefs.scrubTimestamps ? '[REDACTED_URL]' : session.sourceUrl,
        exportedAt: prefs.scrubTimestamps ? String(session.exportedAt || '').slice(0, 10) : session.exportedAt,
        privacyScrubbed: true,
        stats: {
          ...session.stats,
          totalTurns: scrubbedTurns.length,
          userTurns,
          modelTurns,
          thinkingPanels,
          embeddedImages,
          attachedFiles,
        },
        turns: scrubbedTurns,
      },
      redactionCount: counter.redactions,
    };
  }
