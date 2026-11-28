import { branchModel } from "../../DB/Models/branch.model.js";
import { deliveryZoneModel } from "../../DB/Models/deliveryZone.model.js";
import { parsePagination } from "../../utils/branchAccess.js";
import {
  successCreate,
  successFetch,
  successUpdate,
  successDelete,
} from "../../services/success.response.js";
import {
  addService,
  getOneService,
  removeService,
  switchAvailableService,
  updateService,
} from "./deliveryZone.service.js";

const add = async (req, res, next) => {
  try {
    const data = await addService(req.body, req.user);
    successCreate({ res, data });
  } catch (error) {
    return next(error);
  }
};

const getAll = async (req, res, next) => {
  try {
    const { limit, offset } = parsePagination(req.query);
    const where = {};
    if (req.user?.role === "branch_manager") {
      where.branch_id = req.user.branch_id;
    }

    const data = await deliveryZoneModel.findAndCountAll({
      where,
      include: [
        {
          model: branchModel,
          as: "branch",
          attributes: ["name"],
        },
      ],
      order: [["createdAt", "DESC"]],
      ...(limit !== undefined && { limit, offset }),
    });
    successFetch({ res, data });
  } catch (error) {
    return next(error);
  }
};

const getOne = async (req, res, next) => {
  try {
    const { id } = req.params;
    const data = await getOneService(id, req.user);
    successFetch({ res, data });
  } catch (error) {
    return next(error);
  }
};

const update = async (req, res, next) => {
  try {
    const { id } = req.params;
    const data = await updateService({
      id,
      deliveryZoneData: req.body,
      user: req.user,
    });
    successUpdate({ res, data });
  } catch (error) {
    return next(error);
  }
};

const remove = async (req, res, next) => {
  try {
    const { id } = req.params;
    await removeService(id, req.user);
    successDelete({ res });
  } catch (error) {
    return next(error);
  }
};

const switchAvailable = async (req, res, next) => {
  try {
    const { id } = req.params;
    const data = await switchAvailableService(id, req.user);
    successUpdate({ res, data });
  } catch (error) {
    return next(error);
  }
};

export { add, getAll, getOne, update, remove, switchAvailable };
