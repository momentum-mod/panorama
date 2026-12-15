import { OnPanelLoad, PanelHandler } from 'util/module-helpers';

@PanelHandler()
class ControlsLibraryHandler implements OnPanelLoad {
	progressBar1 = $<ProgressBar>('#ProgressBar1');
	updatingProgressBars = true;
	animToggles = $.GetContextPanel().FindChildrenWithClassTraverse('controls-library__anim-toggle');

	onPanelLoad() {
		this.updateProgressBars();
		this.toggleAnimations();
	}

	toggleAnimations() {
		for (const panel of this.animToggles) panel.ToggleClass('controls-library__anim-toggle--on');
		$.Schedule(2, () => this.toggleAnimations());
	}

	updateProgressBars() {
		if (this.progressBar1.value <= this.progressBar1.max) this.progressBar1.value += 0.01;
		else this.progressBar1.value = this.progressBar1.min;

		if (this.updatingProgressBars) {
			$.Schedule(0.1, () => this.updateProgressBars());
		}
	}

	onSimpleContextMenu() {
		UiToolkitAPI.ShowSimpleContextMenu('', '', [
			{
				label: 'Item 1',
				jsCallback: () => $.Msg('Item 1 pressed')
			},
			{
				label: 'Item 2',
				jsCallback: () => $.Msg('Item 2 pressed')
			},
			{
				label: 'Item 3 w/ top separator',
				style: 'TopSeparator',
				jsCallback: () => $.Msg('Item 3 pressed')
			}
		]);
	}
}
