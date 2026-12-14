import { Spinner } from '@/components/ui';

// Full-screen "opening" card, matching the focus-mode player it leads into.
export default function Loading() {
  return (
    <div className="lp-opening" data-system="learner">
      <div>
        <Spinner className="mx-auto h-8 w-8" />
        <b>Please wait a minute</b>
        <span>Opening lesson</span>
      </div>
    </div>
  );
}
