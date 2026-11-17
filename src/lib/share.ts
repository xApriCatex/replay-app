// Browser preview versions: files download.
export async function shareText(text: string, name: string, mimeType: string): Promise<boolean> {
  const url = URL.createObjectURL(new Blob([text], { type: mimeType }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

export function clearFiles() { /* the browser keeps no copies */ }
export const wipeCount = () => 0; // nothing is made in the background in the browser
export function finishCleanup() { /* nothing is ever owed in the browser */ }

export async function pickText(): Promise<string | null> {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.onchange = async () => resolve(input.files?.[0] ? await input.files[0].text() : null);
    input.click();
  });
}
