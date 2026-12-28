import React, { useEffect, useRef, useState } from 'react';

export const XYPad: React.FC<{
  title1: string;
  title2: string;
  initialX?: number;
  initialY?: number;
  resetNonce?: number;
  onChange: (x: number, y: number) => void;
}> = ({ title1, title2, initialX = 0.5, initialY = 0.5, resetNonce = 0, onChange }) => {
  const [x, setX] = useState(initialX);
  const [y, setY] = useState(initialY);
  const [isDragging, setIsDragging] = useState(false);
  const padRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (resetNonce > 0) {
      setX(initialX);
      setY(initialY);
    }
  }, [resetNonce, initialX, initialY]);

  const updatePosition = (e: React.PointerEvent) => {
    if (!padRef.current) return;
    const rect = padRef.current.getBoundingClientRect();
    let newX = (e.clientX - rect.left) / rect.width;
    let newY = 1.0 - (e.clientY - rect.top) / rect.height;
    newX = Math.max(0, Math.min(1, newX));
    newY = Math.max(0, Math.min(1, newY));
    setX(newX);
    setY(newY);
    onChange(newX, newY);
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    setIsDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    updatePosition(e);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging) return;
    updatePosition(e);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    setIsDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  return (
    <div className="w-full h-full p-3 sm:p-4 bg-[#eeeee7] inline-flex flex-col justify-start items-start gap-3 sm:gap-4 select-none">
      <div
        ref={padRef}
        className="w-full aspect-square bg-gray-200 border-2 border-black relative cursor-crosshair touch-none"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <div className="absolute w-full h-[1px] bg-black/20" style={{ bottom: `${y * 100}%` }} />
        <div className="absolute h-full w-[1px] bg-black/20" style={{ left: `${x * 100}%` }} />
        <div
          className="absolute size-5 -ml-2.5 -mb-2.5 sm:size-4 sm:-ml-2 sm:-mb-2 bg-black rounded-full pointer-events-none"
          style={{ left: `${x * 100}%`, bottom: `${y * 100}%` }}
        />
      </div>
      <div className="self-stretch h-0 outline outline-1 outline-offset-[-0.50px] outline-black" />
      <div className="self-stretch inline-flex justify-between items-center gap-2">
        <div className="justify-start text-black text-[15px] sm:text-[17px] font-normal font-rose leading-[1.2] tracking-[0.08em]">
          {title1}
          <br />
          {title2}
        </div>
      </div>
    </div>
  );
};

export const StudioFader: React.FC<{
  title1: string;
  title2: string;
  initialValue?: number;
  resetNonce?: number;
  onChange: (v: number) => void;
}> = ({ title1, title2, initialValue = 0, resetNonce = 0, onChange }) => {
  const [value, setValue] = useState(initialValue);
  const [isDragging, setIsDragging] = useState(false);
  const faderRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (resetNonce > 0) {
      setValue(initialValue);
    }
  }, [resetNonce, initialValue]);

  const updatePosition = (e: React.PointerEvent) => {
    if (!faderRef.current) return;
    const rect = faderRef.current.getBoundingClientRect();
    let newValue = 1.0 - (e.clientY - rect.top) / rect.height;
    newValue = Math.max(0, Math.min(1, newValue));
    setValue(newValue);
    onChange(newValue);
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    setIsDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    updatePosition(e);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging) return;
    updatePosition(e);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    setIsDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  return (
    <div className="w-full h-full p-3 sm:p-4 bg-[#eeeee7] inline-flex flex-col justify-start items-start gap-3 sm:gap-4 select-none">
      <div className="w-full aspect-square flex justify-center py-2">
        <div
          ref={faderRef}
          className="w-14 sm:w-12 h-full flex justify-center relative cursor-ns-resize touch-none"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          <div className="w-8 h-full bg-gray-200 border-2 border-black relative">
            <div className="absolute w-full h-full flex flex-col justify-between py-1">
              {[...Array(9)].map((_, i) => (
                <div key={i} className="w-full h-[1px] bg-black/10" />
              ))}
            </div>
            <div
              className="absolute left-1/2 -translate-x-1/2 w-12 h-7 sm:h-6 -mb-3.5 sm:-mb-3 bg-black rounded pointer-events-none"
              style={{ bottom: `${value * 100}%` }}
            >
              <div className="w-full h-[2px] bg-white/50 mt-3 sm:mt-2.5" />
            </div>
          </div>
        </div>
      </div>
      <div className="self-stretch h-0 outline outline-1 outline-offset-[-0.50px] outline-black" />
      <div className="self-stretch inline-flex justify-between items-center gap-2">
        <div className="justify-start text-black text-[15px] sm:text-[17px] font-normal font-rose leading-[1.2] tracking-[0.08em]">
          {title1}
          <br />
          {title2}
        </div>
        <div className="justify-start text-black text-3xl sm:text-5xl font-bold font-rose leading-none tabular-nums">
          {Math.floor(value * 99)
            .toString()
            .padStart(2, '0')}
        </div>
      </div>
    </div>
  );
};
