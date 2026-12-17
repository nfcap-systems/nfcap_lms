import { Skeleton } from '@/components/admin-ui/skeleton';

export default function Loading() {
  return (
    <div className="flex flex-col gap-4">
      <div>
        <Skeleton className="h-6 w-28" />
        <Skeleton className="mt-2 h-4 w-80" />
      </div>
      <Skeleton className="h-10 w-full max-w-3xl rounded-lg" />
      <Skeleton className="h-64 rounded-lg" />
    </div>
  );
}
