export const successCreate = ({ res, data = undefined, message = "Created Successfully" } = {}) => {
  res.status(201).json({ message, data });
};

export const successLogged = ({ res, token = undefined, message = "Logged in Successfully" } = {}) => {
  res.status(200).json({ message, token });
};

export const successFetch = ({ res, data = undefined, message = "Data fetched Successfully" } = {}) => {
  res.status(200).json({ message, data });
};

export const successUpdate = ({ res, data = undefined, message = "Data updated Successfully" } = {}) => {
  res.status(200).json({ message, data });
};

export const successDelete = ({ res, message = "Data deleted Successfully" } = {}) => {
  res.status(200).json({ message });
};
