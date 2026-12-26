import { showHUD, showToast, Toast } from '@raycast/api';
import { pinActiveBrowserTab } from './lib/bridge';

export default async function PinCurrentTabCommand() {
  const result = await pinActiveBrowserTab();
  if (result) {
    await showHUD(`Pinned "${result.title}" → ${result.space}`);
    return;
  }
  await showToast({
    style: Toast.Style.Failure,
    title: 'Could not pin active tab',
    message:
      'Ensure Arcline Live Bridge is installed (`arcline bridge install`) and an http(s) tab is active.',
  });
}
