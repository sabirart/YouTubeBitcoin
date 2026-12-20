import { useStore } from '../store';
import Hero from './Hero';
import Popover from './Popover';

/**
 * The "Add URL" window under the + button: link box (analyses on its own), preview, Format and Resolution dropdowns,
 * "Use for every download" and the Download button. Closes on an outside click, Esc, or after Download.
 *
 * It stays mounted while closed (only hidden), so a pasted link, its analysis and the chosen settings survive closing
 * and reopening.
 */
export default function AddUrlDialog() {
  const open = useStore((s) => s.addOpen);
  const setAddOpen = useStore((s) => s.setAddOpen);
  return (
    <Popover open={open} onClose={() => setAddOpen(false)} anchorId="add-url-trigger" title="Add URL" widthRem={33.75}>
      <Hero />
    </Popover>
  );
}
