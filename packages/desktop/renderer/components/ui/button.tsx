import React from 'react'

interface ButtonProps {
  id?: string;
  label: string | any;
  icon?: string;
  title?: string;
  ariaLabel?: string;
  ariaExpanded?: boolean;
  ariaControls?: string;
  autoBlur?: boolean;
  disabled?: boolean;
  className?: string;
  tabIndex?: number;
  initialFocus?: boolean;
  dataGamepadCancel?: boolean;
  dataGamepadPagePrev?: boolean;
  dataGamepadPageNext?: boolean;
  onClick?: (e) => void;
}

function Button({
    id,
    label,
    icon,
    title,
    ariaLabel,
    ariaExpanded,
    ariaControls,
    autoBlur = false,
    disabled,
    className,
    tabIndex,
    initialFocus,
    dataGamepadCancel,
    dataGamepadPagePrev,
    dataGamepadPageNext,
    onClick,
}: ButtonProps) {

    if(label === undefined)
        label = 'Button'

    className = className ? 'btn '+className : 'btn'

    return (
        <React.Fragment>
            <button
                id={id}
                type="button"
                className={className}
                title={title}
                aria-label={ariaLabel}
                aria-expanded={ariaExpanded}
                aria-controls={ariaControls}
                tabIndex={tabIndex}
                data-gamepad-initial-focus={initialFocus ? '' : undefined}
                data-gamepad-cancel={dataGamepadCancel ? '' : undefined}
                data-gamepad-page-prev={dataGamepadPagePrev ? '' : undefined}
                data-gamepad-page-next={dataGamepadPageNext ? '' : undefined}
                onClick={onClick}
                disabled={disabled}
                onFocus={(e) => {
                    if (autoBlur === true) {
                        e.target.blur()
                    }
                }}
                style={(icon) ? {
                    backgroundImage: `url(${icon})`,
                    backgroundRepeat: 'no-repeat, no-repeat',
                    backgroundPosition: 'left 10px bottom  50%',
                    backgroundSize: 18,
                    paddingLeft: 35,
                    // height: 41,
                }:{}}>{label}</button>
        </React.Fragment>
    )
}

export default Button
