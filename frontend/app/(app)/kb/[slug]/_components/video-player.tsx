"use client";

import { useEffect, useRef, useState } from "react";
import Hls from "hls.js";

const MUTED_STORAGE_KEY = "techbase.video.muted";

/**
 * HLS.js player with native fallback (Safari), standard keyboard shortcuts,
 * and a poster/play-overlay for the first interaction.
 *
 * Sources:
 *   master  = /api/videos/{id}/segment/hls/master.m3u8
 *   poster  = /api/videos/{id}/segment/poster.jpg
 *
 * Keybindings (YouTube-ish, spec 22 §6):
 *   Space / K         toggle play
 *   Left / Right      seek ±5s
 *   J / L             seek ±10s
 *   M                 toggle mute
 *   F                 toggle fullscreen
 *   0–9               seek to 0–90%
 */
export function VideoPlayer({
  videoId,
  hasCaptions = false,
  resumeAt = 0,
}: {
  videoId: string;
  hasCaptions?: boolean;
  /** Seconds to start from, when this person left partway through. */
  resumeAt?: number;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [error, setError] = useState<string | null>(null);

  const masterUrl = `/api/videos/${videoId}/segment/hls/master.m3u8`;
  const posterUrl = `/api/videos/${videoId}/segment/poster.jpg`;
  const captionsUrl = `/api/videos/${videoId}/segment/transcript/en.vtt`;

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    // Restore mute preference from last visit (default: unmuted).
    const stored = typeof window !== "undefined" ? window.localStorage.getItem(MUTED_STORAGE_KEY) : null;
    video.muted = stored === "true";

    // Persist whatever the user ends up with so the next load matches.
    const onVolumeChange = () => {
      try {
        window.localStorage.setItem(MUTED_STORAGE_KEY, String(video.muted));
      } catch {
        // storage disabled; fine
      }
    };
    video.addEventListener("volumechange", onVolumeChange);

    // Safari / iOS: native HLS. Everyone else: hls.js.
    if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = masterUrl;
      return () => {
        video.removeEventListener("volumechange", onVolumeChange);
      };
    }

    if (!Hls.isSupported()) {
      setError("This browser does not support HLS playback.");
      return () => {
        video.removeEventListener("volumechange", onVolumeChange);
      };
    }

    const hls = new Hls({
      lowLatencyMode: false,
      enableWorker: true,
      maxBufferLength: 30,
    });
    hls.loadSource(masterUrl);
    hls.attachMedia(video);
    hls.on(Hls.Events.ERROR, (_event, data) => {
      if (data.fatal) {
        setError(
          data.details === "manifestLoadError"
            ? "The HLS manifest could not be loaded. The pipeline may still be running."
            : `Playback error: ${data.details}`,
        );
      }
    });

    return () => {
      video.removeEventListener("volumechange", onVolumeChange);
      hls.destroy();
    };
  }, [masterUrl]);

  // Save the position while playing, on pause, and when the page closes.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let saved = -1;
    const save = () => {
      const position = Math.floor(video.ended ? video.duration : video.currentTime);
      if (!Number.isFinite(position) || position === saved || position < 1) return;
      saved = position;
      void fetch(`/api/videos/${videoId}/watch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ position }),
        keepalive: true,
      }).catch(() => {});
    };
    const onTime = () => {
      if (!video.paused && Math.abs(video.currentTime - saved) >= 10) save();
    };
    const onLoaded = () => {
      if (resumeAt > 0) video.currentTime = resumeAt;
    };
    video.addEventListener("loadedmetadata", onLoaded, { once: true });
    video.addEventListener("timeupdate", onTime);
    video.addEventListener("pause", save);
    video.addEventListener("ended", save);
    window.addEventListener("pagehide", save);
    return () => {
      if (!video.paused) save();
      video.removeEventListener("loadedmetadata", onLoaded);
      video.removeEventListener("timeupdate", onTime);
      video.removeEventListener("pause", save);
      video.removeEventListener("ended", save);
      window.removeEventListener("pagehide", save);
    };
    // resumeAt only matters on first load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoId]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const video = videoRef.current;
      if (!video) return;
      const target = event.target as HTMLElement | null;
      if (target && target.tagName && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if (target?.isContentEditable) return;

      // Space must still press a focused button, link, or tab.
      if (event.key === " " && target?.closest("button, a, summary, [role=menuitem]")) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;

      switch (event.key) {
        case " ":
        case "k":
        case "K":
          event.preventDefault();
          if (video.paused) void video.play();
          else video.pause();
          break;
        case "ArrowLeft":
          event.preventDefault();
          video.currentTime = Math.max(0, video.currentTime - 5);
          break;
        case "ArrowRight":
          event.preventDefault();
          video.currentTime = Math.min(video.duration || 0, video.currentTime + 5);
          break;
        case "j":
        case "J":
          event.preventDefault();
          video.currentTime = Math.max(0, video.currentTime - 10);
          break;
        case "l":
        case "L":
          event.preventDefault();
          video.currentTime = Math.min(video.duration || 0, video.currentTime + 10);
          break;
        case "m":
        case "M":
          event.preventDefault();
          video.muted = !video.muted;
          break;
        case "f":
        case "F":
          event.preventDefault();
          if (document.fullscreenElement) void document.exitFullscreen();
          else void video.requestFullscreen();
          break;
        default:
          if (/^[0-9]$/.test(event.key)) {
            event.preventDefault();
            const fraction = parseInt(event.key, 10) / 10;
            if (video.duration > 0) video.currentTime = video.duration * fraction;
          }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="relative aspect-video w-full overflow-hidden bg-black">
      <video
        ref={videoRef}
        controls
        preload="metadata"
        poster={posterUrl}
        playsInline
        data-tb-video={videoId}
        className="h-full w-full"
      >
        {hasCaptions ? (
          <track kind="captions" src={captionsUrl} srcLang="en" label="English" default />
        ) : (
          <track kind="captions" />
        )}
      </video>
      {error ? (
        <div className="absolute inset-x-0 bottom-0 bg-black/80 px-3 py-2 text-[12px] text-white">
          {error}
        </div>
      ) : null}
    </div>
  );
}
