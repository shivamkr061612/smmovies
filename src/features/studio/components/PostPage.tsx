import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Share2, Calendar, Download, ArrowRight, Sparkles, X, Cloud, HardDrive, Link as LinkIcon, Loader2, Tv, Image as ImageIcon, Eye } from "lucide-react";

const EP_REGEX = /(S\d{1,2}\s*E\d{1,3}|Season\s*\d{1,2}\s*Episode\s*\d{1,3}|Episode\s*\d{1,3}|EP\s*\d{1,3}|E\d{1,3})/i;
function extractEpisode(label: string): string | null {
  const m = label?.match(EP_REGEX);
  return m ? m[0].toUpperCase().replace(/\s+/g, "") : null;
}
import { fetchPostContent, slugToPath, resolveMdriveLink, isMdriveLink } from "../services/scraper";
import { POST_LOGOS_TOP, POST_LOGOS_BOTTOM, SITE_BASE_URL, SITE_TITLE, SITE_DESCRIPTION, SITE_LOGO } from "../config/site";
import type { PostContent } from "../types";
import {
  Banner320x50,
  Banner160x600,
  NativeBanner,
  openSmartlink,
} from "./Ads";

interface PostPageProps {
  slug: string;
  fallbackTitle?: string;
  fallbackImage?: string;
  onBack: () => void;
  onSelectCategory: (slug: string) => void;
  categories?: { name: string; slug: string }[];
}

export default function PostPage({
  slug,
  fallbackTitle,
  fallbackImage,
  onBack,
  onSelectCategory,
  categories,
}: PostPageProps) {
  const [post, setPost] = useState<PostContent | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedScreenshot, setSelectedScreenshot] = useState<{ src: string; index: number } | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [popup, setPopup] = useState<{ label: string; loading: boolean; links: string[]; error: string | null } | null>(null);

  useEffect(() => {
    if (!popup && !selectedScreenshot) return;

    const previousOverflow = document.body.style.overflow;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (selectedScreenshot) {
        setSelectedScreenshot(null);
        return;
      }
      if (popup && !popup.loading) setPopup(null);
    };

    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [popup, selectedScreenshot]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setPost(null);

    fetchPostContent(slug)
      .then((data) => {
        if (cancelled) return;
        setPost(data);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error(err);
        setError("Failed to load this post. Please try again.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  // Update document title for SEO
  useEffect(() => {
    if (post?.title) {
      const title = `${post.title} | ${SITE_TITLE}`;
      document.title = title;

      // set meta description (first 160 chars of text)
      const tmp = document.createElement('div');
      tmp.innerHTML = post.bodyHtml || "";
      const text = (tmp.textContent || tmp.innerText || "").trim().replace(/\s+/g, ' ');
      const desc = (post.downloadLinks?.[0]?.label || text.substring(0, 160) || SITE_DESCRIPTION || '').replace(/\n/g, ' ');

      let metaDesc = document.querySelector('meta[name="description"]') as HTMLMetaElement | null;
      if (!metaDesc) {
        metaDesc = document.createElement('meta');
        metaDesc.setAttribute('name', 'description');
        document.head.appendChild(metaDesc);
      }
      metaDesc.setAttribute('content', desc);

      const setMeta = (nameOrProp: string, value: string, isProp = true) => {
        if (!value) return;
        const sel = isProp ? `meta[property="${nameOrProp}"]` : `meta[name="${nameOrProp}"]`;
        let el = document.querySelector(sel) as HTMLMetaElement | null;
        if (!el) {
          el = document.createElement('meta');
          if (isProp) el.setAttribute('property', nameOrProp);
          else el.setAttribute('name', nameOrProp);
          document.head.appendChild(el);
        }
        el.setAttribute('content', value);
      };

      const fullUrl = `${SITE_BASE_URL.replace(/\/$/, '')}${slugToPath(slug)}`;
      setMeta('og:title', title, true);
      setMeta('og:description', desc, true);
      setMeta('og:type', 'article', true);
      setMeta('og:url', fullUrl, true);
      setMeta('og:image', post.imageUrl || SITE_LOGO || '', true);
      setMeta('twitter:card', 'summary_large_image', false);
      setMeta('twitter:title', title, false);
      setMeta('twitter:description', desc, false);
      setMeta('twitter:image', post.imageUrl || SITE_LOGO || '', false);

      // JSON-LD for Movie
      document.getElementById('seo-post-schema')?.remove();
      const ld = {
        '@context': 'https://schema.org',
        '@type': 'Movie',
        name: post.title,
        image: post.imageUrl || SITE_LOGO || undefined,
        url: fullUrl,
        datePublished: post.date || undefined,
        description: desc || undefined,
      };
      const s = document.createElement('script');
      s.id = 'seo-post-schema';
      s.type = 'application/ld+json';
      s.textContent = JSON.stringify(ld);
      document.head.appendChild(s);
    }
  }, [post]);

  // Intercept clicks on any link inside the scraped post body. For mdrive.lol
  // links we resolve the real download URL through the WP REST API and open
  // that instead of redirecting the user through mdrive.lol.
  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    const onClick = (e: MouseEvent) => {
      const target = (e.target as HTMLElement | null)?.closest("a");
      if (!target) return;
      const href = target.getAttribute("href");
      if (!href || href.startsWith("#")) return;
      if (isMdriveLink(href)) {
        e.preventDefault();
        e.stopPropagation();
        handleMdriveClick(href, target.textContent?.trim() || "Download");
        return;
      }
      openSmartlink(href);
    };
    el.addEventListener("click", onClick, true);
    return () => el.removeEventListener("click", onClick, true);
  }, [post]);

  async function handleMdriveClick(url: string, label: string) {
    if (popup?.loading) return;
    setPopup({ label, loading: true, links: [], error: null });
    try {
      openSmartlink(url);
      const links = await resolveMdriveLink(url);
      if (links.length === 0) {
        setPopup({
          label,
          loading: false,
          links: [],
          error: "Could not generate direct links for this option. Please try another.",
        });
        return;
      }
      setPopup({ label, loading: false, links, error: null });
    } catch (err) {
      console.error(err);
      setPopup({
        label,
        loading: false,
        links: [],
        error: "Failed to generate download links. Please try again.",
      });
    }
  }

  function serverLabel(u: string): { name: string; Icon: typeof Cloud } {
    const h = (() => {
      try { return new URL(u).hostname.toLowerCase(); } catch { return ""; }
    })();
    if (h.includes("hubcloud")) return { name: "HubCloud", Icon: Cloud };
    if (h.includes("gdflix")) return { name: "GDFlix", Icon: HardDrive };
    if (h.includes("gdtot")) return { name: "GDToT", Icon: HardDrive };
    if (h.includes("gdmirror")) return { name: "GDMirror", Icon: HardDrive };
    if (h.includes("filepress")) return { name: "FilePress", Icon: HardDrive };
    if (h.includes("mdrive.mom")) return { name: "MDrive", Icon: Cloud };
    if (h.includes("fast-dl")) return { name: "Fast-DL", Icon: Cloud };
    if (h.includes("sdrive")) return { name: "SDrive", Icon: Cloud };
    return { name: h || "Direct Link", Icon: LinkIcon };
  }

  const displayTitle = post?.title || fallbackTitle || "Loading...";
  const displayImage = post?.imageUrl || fallbackImage || "";
  const episodeLabel = post?.downloadLinks
    ?.map((link) => extractEpisode(link.label))
    .find((episode) => episode !== null) ?? null;

  return (
    <>
    <article className="post-content site-glass mx-auto w-full max-w-6xl overflow-hidden rounded-3xl border border-rose-100/10 bg-gradient-to-br from-wine-900/45 via-wine-950/85 to-wine-950 shadow-2xl">
      {/* Top logos */}
      {POST_LOGOS_TOP && POST_LOGOS_TOP.length > 0 && (
        <div className="flex items-center justify-center gap-4 border-b border-border bg-wine-950/30 p-4">
          {POST_LOGOS_TOP.map((u) => (
            <img key={u} src={u} alt="logo" className="h-8 object-contain" />
          ))}
        </div>
      )}

      {/* Back / Share - glass bar */}
      <div className="site-glass flex items-center gap-2 border-b border-border px-3 py-2.5 sm:px-5">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-wine-950/65 px-3 py-1.5 text-sm font-medium text-foreground backdrop-blur-xl transition-all hover:border-rose-400/40 hover:bg-rose-700/20 active:scale-95"
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={2.5} />
          Back
        </button>
        <button
          onClick={() => {
            try {
              const path = `/${slug.replace(/^\//, "").replace(/\/$/, "")}`;
              const full = window.location?.origin ? `${window.location.origin}${path}` : path;
              navigator.clipboard?.writeText(full);
              alert(`Copied to clipboard: ${full}`);
            } catch {
              /* noop */
            }
          }}
          className="ml-auto inline-flex items-center gap-1.5 rounded-xl border border-border bg-wine-950/65 px-3 py-1.5 text-sm font-medium text-foreground backdrop-blur-xl transition-all hover:border-rose-400/40 hover:bg-rose-700/20 active:scale-95"
        >
          <Share2 className="h-4 w-4" strokeWidth={2.2} />
          Share
        </button>
      </div>

      {/* Header */}
      <header className="post-header border-b border-border bg-gradient-to-br from-wine-900/55 via-wine-950/85 to-wine-950 px-4 py-6 sm:px-7 sm:py-8">
        <div className="grid grid-cols-[104px_minmax(0,1fr)] items-end gap-4 min-[480px]:grid-cols-[140px_minmax(0,1fr)] sm:grid-cols-[176px_minmax(0,1fr)] sm:gap-8">
          {displayImage && (
            <div className="relative aspect-[2/3] overflow-hidden rounded-xl border border-rose-100/15 bg-wine-950 shadow-xl shadow-black/30">
              <img
                src={displayImage}
                alt={`${displayTitle} poster`}
                loading="eager"
                className="h-full w-full object-cover"
              />
              <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full border border-rose-100/15 bg-wine-950/85 px-2 py-1 text-[9px] font-bold uppercase tracking-wide text-foreground backdrop-blur-md">
                <ImageIcon className="h-3 w-3 text-rose-400" /> Cover
              </span>
            </div>
          )}
          <div className="min-w-0 pb-1">
            <span className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-rose-400/30 bg-rose-700/15 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-rose-100 sm:mb-3 sm:text-xs">
              {episodeLabel ? <Tv className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />}
              {episodeLabel ? `Series · ${episodeLabel}` : "Movie details"}
            </span>
            <h1 className="post-title break-words text-xl font-black leading-tight text-foreground sm:text-3xl md:text-4xl">
              {displayTitle}
            </h1>

            <div className="post-meta mt-3 flex flex-wrap items-center gap-2.5 text-sm text-muted-foreground sm:mt-4 sm:gap-3">
              {post?.date && (
                <span className="post-date inline-flex items-center gap-1.5 rounded-full border border-border bg-wine-950/55 px-3 py-1.5 text-xs sm:text-sm">
                  <Calendar className="h-4 w-4 text-rose-400" strokeWidth={2} />
                  {post.date}
                </span>
              )}

              {post && post.categories.length > 0 && (
                <div className="post-categories flex flex-wrap items-center gap-2">
                  {post.categories.map((c) => (
                    <button
                      key={c.slug}
                      onClick={() => onSelectCategory(c.slug)}
                      className="category-tag inline-flex items-center rounded-full border border-rose-400/30 bg-rose-700/15 px-3 py-1.5 text-xs font-medium text-rose-100 transition-all hover:border-rose-400/60 hover:bg-rose-700/30"
                    >
                      {c.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Body */}
      <main className="page-body px-4 py-5 sm:px-8 sm:py-8">
        <div className="mx-auto max-w-5xl">
        {/* Top banner */}
        <Banner320x50 className="mb-5" />

        {loading && (
      <div className="space-y-4">
            <div className="h-4 w-full animate-pulse rounded bg-wine-800/70" />
            <div className="h-4 w-5/6 animate-pulse rounded bg-wine-800/70" />
            <div className="h-4 w-3/4 animate-pulse rounded bg-wine-800/70" />
            <div className="mx-auto mt-6 aspect-[2/3] w-full max-w-xs animate-pulse rounded-xl bg-wine-900" />
          </div>
        )}

        {error && !loading && (
          <div className="rounded-2xl border border-destructive/30 bg-destructive/10 p-5 text-center text-destructive">
            <p className="text-sm">{error}</p>
            {displayImage && (
              <img
                src={displayImage}
                alt={displayTitle}
              className="mx-auto mt-4 max-w-xs rounded-xl border border-border"
              />
            )}
          </div>
        )}

        {!loading && !error && post && (
          <div ref={bodyRef}>
            {/* Rendered content */}
            <div
              className="prose-body text-base leading-relaxed text-foreground/85 [&_a]:font-semibold [&_a]:text-rose-400 [&_a:hover]:text-rose-100 [&_strong]:text-foreground [&_b]:text-foreground [&_h1]:text-foreground [&_h2]:text-foreground [&_h3]:text-foreground [&_h4]:text-foreground [&_h5]:text-foreground [&_p]:my-4 [&_p]:text-center [&_img]:mx-auto [&_img]:my-6 [&_img]:rounded-xl [&_img]:shadow-2xl [&_img]:max-w-full [&_img]:h-auto"
              dangerouslySetInnerHTML={{ __html: post.bodyHtml }}
            />

            {/* Screenshots gallery (always shown if available) */}
            {post.screenshots && post.screenshots.length > 0 && (
              <section className="mt-9 border-t border-border pt-6 sm:mt-12 sm:pt-8" aria-labelledby="screenshots-title">
                <div className="mb-4 flex items-center gap-3">
                  <span className="site-glass inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-rose-400/30 text-rose-400">
                    <ImageIcon className="h-5 w-5" strokeWidth={2.2} />
                  </span>
                  <div className="min-w-0">
                    <h3 id="screenshots-title" className="text-base font-bold text-foreground sm:text-lg">Screenshots</h3>
                    <p className="text-xs text-muted-foreground">Preview frames from this release</p>
                  </div>
                  <span className="ml-auto rounded-full border border-border bg-wine-950/60 px-2.5 py-1 text-[10px] font-semibold text-muted-foreground">
                    {post.screenshots.length}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {post.screenshots.map((src, i) => (
                    <button
                      key={`${src}-${i}`}
                      type="button"
                      onClick={() => setSelectedScreenshot({ src, index: i })}
                      aria-label={`View screenshot ${i + 1}`}
                      className="group relative min-w-0 overflow-hidden rounded-xl border border-rose-100/10 bg-wine-950/70 text-left shadow-lg transition-all hover:-translate-y-0.5 hover:border-rose-400/45 hover:shadow-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
                    >
                      <span className="flex aspect-video items-center justify-center overflow-hidden bg-wine-950">
                        <img
                          src={src}
                          alt={`Screenshot ${i + 1} of ${displayTitle}`}
                          loading="lazy"
                          className="h-full w-full object-contain transition-transform duration-300 group-hover:scale-[1.03]"
                          onError={(event) => ((event.currentTarget as HTMLImageElement).style.display = "none")}
                        />
                      </span>
                      <span className="flex items-center justify-between gap-2 border-t border-border px-3 py-2 text-xs font-medium text-muted-foreground transition-colors group-hover:text-foreground">
                        <span>Screenshot {i + 1}</span>
                        <Eye className="h-3.5 w-3.5 text-rose-400" />
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* Native banner between body and quick downloads */}
            <NativeBanner className="my-6" />

            {/* All categories (from listing) */}
            {categories && categories.length > 0 && (
              <div className="mt-8 border-t border-border pt-5">
                <h4 className="mb-3 text-sm font-bold text-muted-foreground">All Categories</h4>
                <div className="flex flex-wrap gap-2">
                  {categories.map((c) => (
                    <button
                      key={c.slug}
                      onClick={() => onSelectCategory(c.slug)}
                      className="inline-flex items-center rounded-lg border border-border bg-wine-950/60 px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-rose-400/50 hover:bg-rose-700/25"
                    >
                      {c.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Post bottom logos */}
            {POST_LOGOS_BOTTOM && POST_LOGOS_BOTTOM.length > 0 && (
              <div className="mt-6 flex flex-wrap items-center justify-center gap-4 px-4 sm:px-8">
                {POST_LOGOS_BOTTOM.map((u) => (
                  <img key={u} src={u} alt="logo" className="h-8 object-contain" />
                ))}
              </div>
            )}

            {/* Bottom banners */}
            <Banner320x50 className="mt-8 lg:hidden" />
            <div className="mt-8 hidden lg:flex lg:justify-center">
              <Banner160x600 />
            </div>
          </div>
        )}
        </div>
      </main>

    </article>

      {selectedScreenshot && typeof document !== "undefined" ? createPortal(
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center p-3 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={`Screenshot ${selectedScreenshot.index + 1} of ${displayTitle}`}
          onClick={() => setSelectedScreenshot(null)}
        >
          <div className="absolute inset-0 bg-wine-950/95 backdrop-blur-xl" />
          <div
            onClick={(event) => event.stopPropagation()}
            className="relative flex max-h-[calc(100dvh-1.5rem)] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-rose-400/30 bg-wine-950/95 shadow-2xl sm:max-h-[calc(100dvh-3rem)]"
          >
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border bg-wine-950/85 px-4 py-3 sm:px-6">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-rose-400">Screenshot preview</p>
                <h2 className="mt-0.5 text-sm font-semibold text-foreground">Screenshot {selectedScreenshot.index + 1}</h2>
              </div>
              <button
                type="button"
                aria-label="Close screenshot"
                onClick={() => setSelectedScreenshot(null)}
                className="rounded-full border border-border bg-wine-900 p-2 text-muted-foreground transition-colors hover:border-rose-400/50 hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-wine-950/70 p-2 sm:p-4">
              <img
                src={selectedScreenshot.src}
                alt={`Screenshot ${selectedScreenshot.index + 1} of ${displayTitle}`}
                className="max-h-full max-w-full object-contain"
              />
            </div>
          </div>
        </div>,
        document.body,
      ) : null}

      {/* Download links popup - centered modal */}
      {popup && typeof document !== "undefined" ? createPortal(
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center p-3 sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-labelledby="download-dialog-title"
          onClick={() => !popup.loading && setPopup(null)}
        >
          <div className="absolute inset-0 bg-wine-950/85 backdrop-blur-lg" />
          <div
            onClick={(event) => event.stopPropagation()}
            className="site-glass relative flex max-h-[calc(100dvh-1.5rem)] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-rose-400/30 bg-gradient-to-br from-wine-900/95 via-wine-950/98 to-wine-950 shadow-2xl sm:max-h-[calc(100dvh-2.5rem)]"
          >
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border bg-wine-950/75 px-4 py-4 sm:px-6">
              <div className="min-w-0">
                <p className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-rose-400 sm:text-[11px]">
                  <Download className="h-3.5 w-3.5" /> Direct download
                </p>
                <h2 id="download-dialog-title" className="mt-1 line-clamp-2 text-base font-bold leading-snug text-foreground sm:text-lg">
                  {popup.label}
                </h2>
                {(() => {
                  const ep = extractEpisode(popup.label);
                  return ep ? (
                    <span className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-rose-400/35 bg-rose-700/20 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-rose-100">
                      <Tv className="h-3 w-3" strokeWidth={2.5} /> Episode {ep}
                    </span>
                  ) : null;
                })()}
              </div>
              <button
                type="button"
                onClick={() => !popup.loading && setPopup(null)}
                disabled={popup.loading}
                className="shrink-0 rounded-full border border-border bg-wine-900/80 p-2 text-muted-foreground transition-colors hover:border-rose-400/50 hover:bg-rose-700/20 hover:text-foreground disabled:opacity-50"
                aria-label="Close download choices"
              >
                <X className="h-4 w-4" strokeWidth={2.5} />
              </button>
            </div>

            <div className="min-h-0 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 sm:py-5">
              {popup.loading && (
                <div className="flex flex-col items-center justify-center gap-3 py-10">
                  <span className="inline-flex h-14 w-14 items-center justify-center rounded-2xl border border-rose-400/30 bg-rose-700/15">
                    <Loader2 className="h-7 w-7 animate-spin text-rose-400" strokeWidth={2.2} />
                  </span>
                  <p className="text-sm font-semibold text-foreground">Preparing your download</p>
                  <p className="text-xs text-muted-foreground">Please wait a moment</p>
                </div>
              )}

              {!popup.loading && popup.error && (
                <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-center text-sm text-destructive">
                  {popup.error}
                </div>
              )}

              {!popup.loading && !popup.error && popup.links.length > 0 && (
                <>
                  <p className="mb-3 text-xs text-muted-foreground">Choose a server</p>
                  <div className="space-y-2.5">
                    {popup.links.map((u, idx) => {
                      const { name, Icon } = serverLabel(u);
                      return (
                        <a
                          key={idx}
                          href={u}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => openSmartlink(u)}
                          className="group flex items-center justify-between gap-3 rounded-xl border border-rose-400/25 bg-gradient-to-r from-rose-700/20 to-wine-900/55 px-3 py-3.5 text-sm font-semibold text-foreground transition-all hover:-translate-y-0.5 hover:border-rose-400/55 hover:from-rose-700/35 hover:to-wine-800/70 hover:shadow-lg active:scale-[0.99] sm:px-4"
                        >
                          <span className="flex min-w-0 items-center gap-3">
                            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-rose-400/30 bg-rose-700/20 text-rose-100">
                              <Icon className="h-4 w-4" strokeWidth={2.4} />
                            </span>
                            <span className="flex min-w-0 flex-col">
                              <span className="truncate">{name}</span>
                              <span className="inline-flex items-center gap-1 text-[10px] font-medium text-muted-foreground">
                                {(() => {
                                  const ep = extractEpisode(popup.label);
                                  return ep ? (
                                    <>
                                      <Tv className="h-2.5 w-2.5" strokeWidth={2.5} />
                                      <span className="font-bold text-rose-400">{ep}</span>
                                      <span>·</span>
                                    </>
                                  ) : null;
                                })()}
                                <span>Fast download</span>
                              </span>
                            </span>
                          </span>
                          <ArrowRight className="h-4 w-4 shrink-0 text-rose-400 transition-transform group-hover:translate-x-1" strokeWidth={2.4} />
                        </a>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>,
        document.body,
      ) : null}
    </>
  );
}
