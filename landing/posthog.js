// PostHog web snippet, shared by every page (a plain static site has no bundler or env to read, and the project token is public).
// Each page loads it from <head> with <script src="/posthog.js"></script>; later code reaches the client as window.posthog.
!function(t,e){var o,n,p,r;e.__SV||(window.posthog=e,e._i=[],e.init=function(i,s,a){function g(t,e){var o=e.split(".");2==o.length&&(t=t[o[0]],e=o[1]),t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}}(p=t.createElement("script")).type="text/javascript",p.crossOrigin="anonymous",p.async=!0,p.src=s.api_host.replace(".i.posthog.com","-assets.i.posthog.com")+"/static/array.js",(r=t.getElementsByTagName("script")[0]).parentNode.insertBefore(p,r);var u=e;for(void 0!==a?u=e[a]=[]:a="posthog",u.people=u.people||[],Object.defineProperty(u,"toString",{configurable:!0,enumerable:!0,writable:!0,value:function(t){var e="posthog";return"posthog"!==a&&(e+="."+a),t||(e+=" (stub)"),e}}),Object.defineProperty(u.people,"toString",{configurable:!0,enumerable:!0,writable:!0,value:function(){return u.toString(1)+".people (stub)"}}),o="init capture register register_once register_for_session unregister unregister_for_session getFeatureFlag getFeatureFlagResult isFeatureEnabled reloadFeatureFlags updateEarlyAccessFeatureEnrollment getEarlyAccessFeatures on onFeatureFlags onSessionId getSurveys getActiveMatchingSurveys renderSurvey canRenderSurvey getNextSurveyStep identify setPersonProperties group resetGroups setPersonPropertiesForFlags resetPersonPropertiesForFlags setGroupPropertiesForFlags resetGroupPropertiesForFlags reset get_distinct_id getGroups get_session_id get_session_replay_url alias set_config startSessionRecording stopSessionRecording sessionRecordingStarted captureException loadToolbar get_property getSessionProperty createPersonProfile opt_in_capturing opt_out_capturing has_opted_in_capturing has_opted_out_capturing clear_opt_in_out_capturing debug".split(" "),n=0;n<o.length;n++)g(u,o[n]);e._i.push([i,s,a])},e.__SV=1)}(document,window.posthog||[]);
posthog.init('phc_pP3mTdrQ332W4haHdEpY8BhRhfxq8WgQUV9xM3D6cRLh', {
    api_host: '/ingest', // proxied by vercel.json rewrites, so ad blockers don't drop the events
    ui_host: 'https://eu.posthog.com',
    defaults: '2026-08-30',
    capture_exceptions: true, // exception autocapture: window.onerror + unhandledrejection -> $exception
});

// Custom events for the landing site's meaningful actions, delegated so every page and generated blog post is covered.
document.addEventListener('click', function (ev) {
  try {
    var target = ev.target && ev.target.closest ? ev.target : null;
    if (!target) return;
    var a = target.closest('a[href]');
    if (a) {
      var url = new URL(a.getAttribute('href'), location.href);
      if (/\.exe$/i.test(url.pathname)) {
        posthog.capture('installer_download_clicked', {
          file_name: url.pathname.split('/').pop(),
          page_path: location.pathname,
          link_text: (a.textContent || '').trim().slice(0, 60),
        });
      } else if (url.hostname === 'github.com' && url.pathname.indexOf('/goprocker/Islet') === 0) {
        var rest = url.pathname.slice('/goprocker/Islet'.length);
        posthog.capture('github_link_clicked', {
          link_type: a.classList.contains('star') ? 'star' : /^\/issues/.test(rest) ? 'issues' : /^\/releases/.test(rest) ? 'releases' : 'repo',
          link_path: url.pathname,
          page_path: location.pathname,
        });
      }
      return;
    }
    if (target.closest('#cplink')) {
      posthog.capture('download_link_shared', {
        method: navigator.share ? 'share' : 'copy',
        page_path: location.pathname,
      });
    }
  } catch (e) {
    // analytics must never break the page
  }
});
