/*
 * Varify <> FullStory: send ONE event per delivered experiment/assigned variation.
 * Works with:
 *   - varify.debug.experiments[] (id, slug, delivered, variations[])
 *   - varify.appliedExperiments  (may map by id or slug; may contain variation ref)
 * Fires: FS('trackEvent', { name: 'Varify Experiment Viewed', properties: {...} })
 * Developed by CXperts
 */

(function () {
  var partnerCode =
    (window.__PB_DELIVERY__) ||
    (window.dataLayer && (function () {
      try {
        for (let i = window.dataLayer.length - 1; i >= 0; i--) {
          if (window.dataLayer[i] && window.dataLayer[i].pb_delivery) {
            return window.dataLayer[i].pb_delivery;
          }
        }
      } catch (e) {}
      return null;
    })()) ||
    "CXperts";

  function waitUntil(cond, cb, timeoutMs = 8000, intervalMs = 50) {
    const t0 = Date.now();
    (function tick() {
      try { if (cond()) return cb(); } catch (e) {}
      if (Date.now() - t0 >= timeoutMs) return;
      setTimeout(tick, intervalMs);
    })();
  }
  function fsReady(cb) { waitUntil(() => typeof window.FS === 'function', cb); }
  function varifyReady(cb) { waitUntil(() => window.varify && varify.debug && Array.isArray(varify.debug.experiments), cb); }

  function buildAppliedIndex(v) {
    const idx = { byId: new Map(), bySlug: new Map() };
    const src = v && v.appliedExperiments;
    if (!src) return idx;

    Object.keys(src).forEach(key => {
      const val = src[key];
      const record = typeof val === 'string'
        ? { variation: { slug: val } }
        : val;
      if (/^\d+$/.test(key)) {
        idx.byId.set(Number(key), record);
      } else {
        idx.bySlug.set(key, record);
      }
    });
    return idx;
  }

  function firstTargetingRule(pageTargeting) {
    if (!Array.isArray(pageTargeting)) return undefined;
    for (const group of pageTargeting) {
      const rule = Array.isArray(group) ? group[0] : group;
      if (rule && typeof rule === 'object') {
        return { condition: rule.condition, type: rule.type };
      }
    }
    return undefined;
  }

  function resolveAssignedVariation(exp, appliedIdx) {
    const hit = appliedIdx.byId.get(exp.id) || appliedIdx.bySlug.get(exp.slug);
    if (hit && hit.variation) {
      const list = Array.isArray(exp.variations) ? exp.variations : [];
      if (hit.variation.id != null) {
        const m = list.find(v => v.id === hit.variation.id);
        if (m) return m;
      }
      if (hit.variation.slug) {
        const m = list.find(v => v.slug === hit.variation.slug);
        if (m) return m;
      }
      return hit.variation;
    }
    if (typeof hit === 'string') {
      const m = (exp.variations || []).find(v => v.slug === hit);
      if (m) return m;
    }
    if (exp.delivered && Array.isArray(exp.variations) && exp.variations.length === 1) {
      return exp.variations[0];
    }
    return null;
  }

  window.__varifyFsSent = window.__varifyFsSent || new Set();

  function run() {
    try {
      // Stamp partner on page properties once (handy global filter in FS UI)
      if (partnerCode) {
        FS('setProperties', { type: 'page', properties: { delivery_partner: partnerCode } });
      }
    } catch (e) { /* ignore */ }

    const v = window.varify;
    const experiments = v.debug.experiments || [];
    const appliedIdx = buildAppliedIndex(v);

    experiments.forEach(exp => {
      const isDelivered = !!exp.delivered || appliedIdx.byId.has(exp.id) || appliedIdx.bySlug.has(exp.slug);
      if (!isDelivered) return;

      const dedupeKey = `exp:${exp.id || exp.slug}`;
      if (window.__varifyFsSent.has(dedupeKey)) return;

      const assigned = resolveAssignedVariation(exp, appliedIdx);
      if (!assigned) return;

      window.__varifyFsSent.add(dedupeKey);

      try {
        FS('trackEvent', {
          name: 'Varify Experiment Viewed',
          properties: {
            experiment_id: exp.id,
            experiment_slug: exp.slug,
            variation_id: assigned.id,
            variation_slug: assigned.slug,
            variation_name: assigned.name,
            delivered: !!exp.delivered,
            trackingEnabled: !!exp.trackingEnabled,
            qa: !!exp.qa,
            pageTargeting: firstTargetingRule(exp.pageTargeting),
            page: { url: location.href, path: location.pathname + location.search, title: document.title },
            delivery_partner: partnerCode
          }
        });
      } catch (e) {
        // do nothing
      }
    });
  }

  fsReady(() => varifyReady(run));
})();
