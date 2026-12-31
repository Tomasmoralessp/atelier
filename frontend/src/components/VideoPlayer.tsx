import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";

import { api, assetUrl, needsCopy, type Artwork } from "@/lib/api";

const POLL_MS = 2500;

/** Plays the file, or the MP4 copy the server makes of formats that do not play here. */
export function VideoPlayer({ artwork }: { artwork: Artwork }) {
  const wanted = needsCopy(artwork);
  const { data, isLoading } = useQuery({
    queryKey: ["playable", artwork.id],
    queryFn: () => api.playable(artwork.id),
    enabled: wanted,
    refetchInterval: (query) => (query.state.data?.status === "working" ? POLL_MS : false),
  });

  if (wanted && (isLoading || data?.status === "working")) {
    return (
      <div role="status" className="max-w-sm space-y-3 text-center text-sm text-muted-foreground">
        {artwork.thumb_url && (
          <img src={assetUrl(artwork.thumb_url)} alt="" className="mx-auto max-h-72 rounded-[3px]" />
        )}
        <p className="flex items-center justify-center gap-2 text-foreground">
          <Loader2 className="size-4 animate-spin" /> Preparing the video
        </p>
        <p>
          {artwork.file_extension.toUpperCase()} files do not play here, so Atelier makes a copy to
          watch. A long one can take a while. The original is not changed.
        </p>
      </div>
    );
  }
  if (wanted && data?.status !== "ready") {
    return (
      <p className="max-w-sm text-center text-sm text-muted-foreground">
        This {artwork.file_extension.toUpperCase()} video cannot be played here. The file is safe:
        download it to open it with another player.
      </p>
    );
  }
  return (
    <video
      src={assetUrl(data?.url ?? artwork.file_url)}
      poster={artwork.thumb_url ? assetUrl(artwork.thumb_url) : undefined}
      controls
      className="max-h-[calc(100vh-8rem)] max-w-full rounded-[3px]"
    />
  );
}
