import React, { useState } from "react";

import "./Slider.css";

const Slider = ({ min = 0, max = 100, step = 1, initial = 0, onChange }) => {
  const [value, setValue] = useState(initial);

  const handleChange = (event) => {
    const newValue = Number(event.target.value);
    setValue(newValue);
    if (onChange) {
      onChange(newValue);
    }
  };

  return (
    <div className="slider-control">
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={handleChange}
        className="slider-input"
      />
      <span className="slider-value">{value}</span>
    </div>
  );
};

export default Slider;
