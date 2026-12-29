import { Ride, keepRiding, type RideNews, type RideSize } from './ride';

// The page's own thread is busy with loading for seconds at a time. Here nothing gets in the way.
let ride: Ride | null = null;
let size: RideSize = { width: 1, height: 1, px: 1 };

self.onmessage = ({ data }: MessageEvent<RideNews>) => {
  if (data.type === 'start') {
    ({ size } = data);
    ride = new Ride(data.still);
    keepRiding(ride, data.canvas, () => size);
  } else if (data.type === 'size') ({ size } = data);
  else if (data.type === 'progress') ride?.progress(data.done);
  else ride?.arrive();
};
