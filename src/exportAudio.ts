import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

export interface ExportAudioResult {
  ok: boolean;
  message: string;
}

function buildTimestamp(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  return `${y}${m}${d}-${hh}${mm}${ss}`;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('音频编码失败'));
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIndex = result.indexOf(',');
      if (commaIndex === -1) {
        reject(new Error('音频编码格式无效'));
        return;
      }
      resolve(result.slice(commaIndex + 1));
    };
    reader.readAsDataURL(blob);
  });
}

export async function exportRecordedAudio(
  blob: Blob,
  blobUrl: string,
  ext = 'wav'
): Promise<ExportAudioResult> {
  const stamp = buildTimestamp();
  const asciiFilename = `byte-beats-${stamp}.${ext}`;
  const displayFilename = `字节节拍-${stamp}.${ext}`;
  const mimeType = blob.type || (ext === 'wav' ? 'audio/wav' : `audio/${ext}`);

  // 1. Native Android / iOS Capacitor APK path: write via Filesystem + open native Share Sheet
  if (Capacitor.isNativePlatform()) {
    try {
      const base64Data = await blobToBase64(blob);

      // Always write to Cache first (requires zero storage permissions on Android 10-16)
      const cacheFile = await Filesystem.writeFile({
        path: asciiFilename,
        data: base64Data,
        directory: Directory.Cache,
      });

      // Best-effort persistent copy in Documents/ByteBeats so it's also accessible in File Manager
      let savedToDocuments = false;
      try {
        await Filesystem.writeFile({
          path: `ByteBeats/${asciiFilename}`,
          data: base64Data,
          directory: Directory.Documents,
          recursive: true,
        });
        savedToDocuments = true;
      } catch {
        // Documents write may be restricted on some ROMs; Share from Cache still works
      }

      try {
        await Share.share({
          title: '字节节拍录音',
          text: '使用字节节拍创作的复古街机节拍',
          files: [cacheFile.uri],
          dialogTitle: '保存或分享 WAV 录音',
        });
        return {
          ok: true,
          message: savedToDocuments
            ? `已保存至「文档/ByteBeats/${asciiFilename}」并调起系统分享`
            : '已调起系统分享与保存面板',
        };
      } catch (shareErr: any) {
        const msg = String(shareErr?.message || '');
        if (/cancel/i.test(msg)) {
          return {
            ok: true,
            message: savedToDocuments
              ? `录音已保存在「文档/ByteBeats/${asciiFilename}」`
              : '已取消分享',
          };
        }
        if (savedToDocuments) {
          return {
            ok: true,
            message: `录音已保存至「文档/ByteBeats/${asciiFilename}」`,
          };
        }
        throw shareErr;
      }
    } catch (err: any) {
      console.error('Native audio export failed:', err);
      return {
        ok: false,
        message: `导出失败：${err?.message || '请稍后重试'}`,
      };
    }
  }

  // 2. Mobile Web Browser path: prefer Web Share API when supported on touch devices
  const isTouchMobile =
    typeof navigator !== 'undefined' &&
    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

  if (isTouchMobile && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const file = new File([blob], displayFilename, { type: mimeType });
      if (!navigator.canShare || navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: '字节节拍录音',
          files: [file],
        });
        return { ok: true, message: '已调起系统分享面板' };
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        return { ok: true, message: '已取消分享' };
      }
    }
  }

  // 3. Desktop & Fallback Web download path
  try {
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = displayFilename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return { ok: true, message: `已开始下载 ${displayFilename}` };
  } catch (err: any) {
    return { ok: false, message: `下载失败：${err?.message || '请重试'}` };
  }
}

export async function exportLibraryJsonBackup(jsonText: string): Promise<ExportAudioResult> {
  const stamp = buildTimestamp();
  const asciiFilename = `byte-beats-backup-${stamp}.json`;

  if (Capacitor.isNativePlatform()) {
    try {
      const base64Data = await blobToBase64(
        new Blob([jsonText], { type: 'application/json;charset=utf-8' })
      );
      const cacheFile = await Filesystem.writeFile({
        path: asciiFilename,
        data: base64Data,
        directory: Directory.Cache,
      });

      let savedToDocuments = false;
      try {
        await Filesystem.writeFile({
          path: `ByteBeats/${asciiFilename}`,
          data: base64Data,
          directory: Directory.Documents,
          recursive: true,
        });
        savedToDocuments = true;
      } catch {
        // Fallback to Share from Cache
      }

      try {
        await Share.share({
          title: '字节节拍套件库备份',
          files: [cacheFile.uri],
          dialogTitle: '保存或分享套件库备份 (JSON)',
        });
      } catch (shareErr: any) {
        if (!/cancel/i.test(String(shareErr?.message || '')) && !savedToDocuments) {
          throw shareErr;
        }
      }

      return {
        ok: true,
        message: savedToDocuments
          ? `已备份至「文档/ByteBeats/${asciiFilename}」`
          : '已调起系统分享保存备份文件',
      };
    } catch (err: any) {
      return { ok: false, message: `备份导出失败：${err?.message || '请稍后重试'}` };
    }
  }

  try {
    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = asciiFilename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { ok: true, message: `已下载备份 ${asciiFilename}` };
  } catch (err: any) {
    return { ok: false, message: `备份导出失败：${err?.message || '请重试'}` };
  }
}
