import { useState } from "react";
import { Download, ExternalLink, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { assetUrl, labelize, type Artwork } from "@/lib/api";
import { currentConfig, saveConfig } from "@/lib/config";
import { editorName, pickApp } from "@/lib/editorApp";
import { cn, isTauri } from "@/lib/utils";
import { Button } from "@/components/ui/button";

/** The photo or video, big. Formats that cannot be shown here open in another app. */
export function WorkView({ artwork, short }: { artwork: Artwork; short: boolean }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <OpenElsewhere artwork={artwork} />;

  const size = cn(
    "max-w-full rounded-[3px]",
    short ? "max-h-[calc(100vh-16rem)]" : "max-h-[calc(100vh-8rem)]",
  );
  if (artwork.file_type === "video")
    return (
      <video
        src={assetUrl(artwork.file_url)}
        poster={artwork.thumb_url ? assetUrl(artwork.thumb_url) : undefined}
        controls
        onError={() => setFailed(true)}
        // Only the sound plays: the picture is in a format unknown here.
        onLoadedMetadata={(e) => e.currentTarget.videoWidth || setFailed(true)}
        className={size}
      />
    );
  return (
    <img
      src={assetUrl(artwork.file_url)}
      alt={labelize(artwork.image_type)}
      onError={() => setFailed(true)}
      className={cn(size, "object-contain")}
    />
  );
}

function OpenElsewhere({ artwork }: { artwork: Artwork }) {
  const [noThumb, setNoThumb] = useState(!artwork.thumb_url);
  const [progress, setProgress] = useState<number | null>(null);
  const [app, setApp] = useState(currentConfig.openWithApp);
  const format = artwork.file_extension.toUpperCase();

  const open = async () => {
    setProgress(0);
    try {
      await (await import("@/lib/openWith")).openWith(artwork, setProgress);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : typeof e === "string" ? e : "Could not open it");
    } finally {
      setProgress(null);
    }
  };

  const chooseApp = async () => {
    const chosen = await pickApp(`Choose the app to open ${format} files`);
    if (!chosen) return;
    await saveConfig({ ...currentConfig, openWithApp: chosen });
    setApp(chosen);
    await open();
  };

  return (
    <div className="flex max-w-md flex-col items-center gap-5 text-center">
      {!noThumb && (
        <img
          src={assetUrl(artwork.thumb_url!)}
          alt=""
          onError={() => setNoThumb(true)}
          className="max-h-[50vh] rounded-[3px]"
        />
      )}
      <p className="text-sm text-muted-foreground">
        Atelier cannot show {format} files. Open it in another app.
      </p>
      {isTauri ? (
        <div className="flex flex-wrap justify-center gap-2">
          <Button disabled={progress !== null} onClick={() => void open()}>
            {progress === null ? (
              <ExternalLink className="size-4" />
            ) : (
              <Loader2 className="size-4 animate-spin" />
            )}
            {progress !== null
              ? `Getting the file ${Math.round(progress * 100)}%`
              : app
                ? `Open in ${editorName(app)}`
                : "Open"}
          </Button>
          <Button variant="outline" disabled={progress !== null} onClick={() => void chooseApp()}>
            Open with…
          </Button>
        </div>
      ) : (
        <Button asChild>
          <a href={assetUrl(artwork.file_url)} download={artwork.original_name ?? true}>
            <Download className="size-4" /> Download
          </a>
        </Button>
      )}
    </div>
  );
}
