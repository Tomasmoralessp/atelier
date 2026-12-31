import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Check, Loader2, Pencil, X } from "lucide-react";
import { toast } from "sonner";

import type { Artwork } from "@/lib/api";
import type { Edit } from "@/lib/editWork";
import { loadOrder, saveOrder } from "@/lib/browseOrder";
import { currentConfig, saveConfig } from "@/lib/config";
import { editorName, pickEditor } from "@/lib/editorApp";
import { useReplaceArtwork } from "@/lib/queries";
import { Button } from "@/components/ui/button";

const message = (e: unknown, fallback: string) =>
  e instanceof Error ? e.message : typeof e === "string" ? e : fallback;

/** Desktop app: edit the photo in the computer's own editor, then put it back. */
export function EditPhoto({ artwork }: { artwork: Artwork }) {
  const navigate = useNavigate();
  const replace = useReplaceArtwork();
  const [edit, setEdit] = useState<Edit | null>(null);
  const [opening, setOpening] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!edit) return;
    const timer = setInterval(async () => {
      try {
        setSaved(await (await import("@/lib/editWork")).wasSaved(edit));
      } catch {
        // The editor may be writing the file right now: look again later.
      }
    }, 1500);
    return () => clearInterval(timer);
  }, [edit]);

  const open = async () => {
    setOpening(true);
    try {
      setEdit(await (await import("@/lib/editWork")).startEdit(artwork));
      setSaved(false);
    } catch (e) {
      toast.error(message(e, "Could not open the photo"));
    } finally {
      setOpening(false);
    }
  };

  /** Another app, also for the next photos. */
  const openElsewhere = async () => {
    const app = await pickEditor();
    if (!app || !edit) return;
    try {
      await saveConfig({ ...currentConfig, editorApp: app });
      await (await import("@/lib/editWork")).openInEditor(edit.path);
    } catch (e) {
      toast.error(message(e, "Could not open the photo"));
    }
  };

  const discard = async () => {
    if (edit) await (await import("@/lib/editWork")).discardEdit(edit).catch(() => {});
    setEdit(null);
    setSaved(false);
  };

  const confirm = async () => {
    if (!edit) return;
    try {
      const id = await replace.mutateAsync({ work: artwork, edit });
      setEdit(null);
      saveOrder(loadOrder().map((x) => (x === artwork.id ? id : x)));
      toast.success("Photo replaced");
      navigate(`/artwork/${id}`, { replace: true });
    } catch (e) {
      toast.error(message(e, "Could not replace the photo"));
    }
  };

  if (!edit)
    return (
      <Button variant="outline" size="sm" className="w-full" disabled={opening} onClick={open}>
        {opening ? <Loader2 className="size-4 animate-spin" /> : <Pencil className="size-4" />} Edit
        in {editorName(currentConfig.editorApp)}
      </Button>
    );

  return (
    <div className="space-y-3 rounded-md border border-border p-3" role="status">
      <p className="text-sm text-muted-foreground">
        {saved
          ? "Edited photo ready. It takes the place of this one, and the original stays behind it as another version."
          : `Open in ${editorName(currentConfig.editorApp)}. Edit the photo and save it over the same file, then come back.`}
      </p>
      {!saved && (
        <button
          type="button"
          className="text-sm underline underline-offset-4"
          onClick={openElsewhere}
        >
          Open with another app…
        </button>
      )}
      <div className="flex gap-2">
        <Button
          size="sm"
          className="flex-1"
          disabled={!saved || replace.isPending}
          onClick={confirm}
        >
          {replace.isPending ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Check className="size-4" />
          )}{" "}
          Replace
        </Button>
        <Button variant="outline" size="sm" disabled={replace.isPending} onClick={discard}>
          <X className="size-4" /> Cancel
        </Button>
      </div>
    </div>
  );
}
