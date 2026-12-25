import { PanelHandler } from 'util/module-helpers';

/**
 * A progress bar that fills from bottom to top.
 */
@PanelHandler({ exposeToPanel: true })
export class VerticalProgressBarHandler {
	readonly panels = {
		fill: $<Panel>('#Fill')
	};

	private _value = 0;

	/** How much of the bar is filled, from 0 to 1 */
	get value(): number {
		return this._value;
	}

	set value(value: number) {
		this._value = Math.min(Math.max(value, 0), 1);
		this.panels.fill.style.height = `${this._value * 100}%`;
	}
}
