import React from "react";

import { ExplorerMenu, MenuSection } from "@/components/ExplorerFilterMenu";
import { EXAM_ORDERS, REVIEW_ORDER } from "@/components/explorerOrder";
import MaterialIcon from "@/components/MaterialIcon";

/**
 * The order button beside Filters, and its menu of orders for the IEC
 * Explorer's grid (explorerOrder.js). Choosing one closes the menu; choosing
 * the one in use sorts again. `withText` names the order on the button.
 *
 * @param {object} props
 * @param {string} props.order the one in use
 * @param {string[]} props.orders the ones this list offers
 * @param {(order: string) => void} props.onChoose
 * @param {boolean} [props.withText]
 */
export default function ExplorerOrderMenu({
  order,
  orders,
  onChoose,
  withText = false,
}) {
  const choose = (event, key) => {
    event.currentTarget.closest("[popover]").hidePopover();
    onChoose(key);
  };
  const { label } = EXAM_ORDERS[order];
  return (
    <ExplorerMenu
      icon="swap_vert"
      label={`Order: ${label}`}
      menuLabel="Order of the thumbnails"
      text={withText ? label : null}
      isOn={order !== REVIEW_ORDER}
    >
      <MenuSection title="Order">
        <div className="iec-explorer__orders">
          {orders.map((key) => (
            <button
              key={key}
              type="button"
              className={`iec-explorer__order${
                key === order ? " is-active" : ""
              }`}
              aria-pressed={key === order}
              title={EXAM_ORDERS[key].title}
              onClick={(event) => choose(event, key)}
            >
              <MaterialIcon icon={EXAM_ORDERS[key].icon} />
              {EXAM_ORDERS[key].label}
            </button>
          ))}
        </div>
      </MenuSection>
    </ExplorerMenu>
  );
}
