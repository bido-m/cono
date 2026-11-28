import { userModel } from "../../DB/Models/user.model.js";
import { branchModel } from "../../DB/Models/branch.model.js";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import config from "../../utils/config.js";
import { AppError } from "../../utils/AppError.js";

export const registerService = async (userData) => {
  const {
    branch_id,
    first_name,
    last_name,
    phone,
    email,
    password,
    confirmPassword,
    role,
  } = userData;

  const existUser = await userModel.findOne({ where: { phone } });
  if (existUser) {
    throw new AppError(409, "User already exist!");
  }

  if (email) {
    const existEmail = await userModel.findOne({ where: { email } });
    if (existEmail) {
      throw new AppError(409, "Email already in use!");
    }
  }

  if (branch_id) {
    const branch = await branchModel.findByPk(branch_id);
    if (!branch) {
      throw new AppError(404, "Branch Not Found!");
    }
  }

  if (password !== confirmPassword) {
    throw new AppError(400, "Password doesn't match");
  }

  const hashedPass = bcrypt.hashSync(password, 12);

  const created = await userModel.create({
    branch_id: branch_id || null,
    first_name,
    last_name,
    phone,
    email,
    password: hashedPass,
    role,
  });

  const { password: _removed, ...safeData } = created.toJSON();
  return safeData;
};

export const loginService = async ({ phone, password }) => {
  const user = await userModel.findOne({ where: { phone } });

  if (!user) {
    throw new AppError(401, "Invalid credentials");
  }

  const isPasswordMatch = bcrypt.compareSync(password, user.password);
  if (!isPasswordMatch) {
    throw new AppError(401, "Invalid credentials");
  }

  if (!user.is_active) {
    throw new AppError(403, "User account is deactivated");
  }

  const token = jwt.sign({ id: user.id }, config.JWT_SECRET, {
    expiresIn: "1d",
  });

  return token;
};
