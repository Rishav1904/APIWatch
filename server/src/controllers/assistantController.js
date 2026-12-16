import { z } from "zod";
import * as assistantService from "../ai/assistantService.js";

export const createConversationSchema = z.object({
  title: z.string().trim().max(255).optional(),
  endpointId: z.number().int().positive().nullable().optional(),
  incidentId: z.number().int().positive().nullable().optional(),
});

export const sendMessageSchema = z.object({
  question: z.string().trim().min(2).max(2000),
});

export async function listConversations(req, res, next) {
  try {
    const conversations = await assistantService.listConversations(req.workspaceId, req.user.id);
    res.json({ conversations });
  } catch (err) {
    next(err);
  }
}

export async function createConversation(req, res, next) {
  try {
    const conversation = await assistantService.createConversation(
      req.workspaceId,
      req.user.id,
      req.body,
    );
    res.status(201).json({ conversation });
  } catch (err) {
    next(err);
  }
}

export async function getConversation(req, res, next) {
  try {
    const data = await assistantService.getConversationMessages(
      req.workspaceId,
      req.user.id,
      Number(req.params.conversationId),
    );
    res.json(data);
  } catch (err) {
    next(err);
  }
}

export async function deleteConversation(req, res, next) {
  try {
    await assistantService.deleteConversation(
      req.workspaceId,
      req.user.id,
      Number(req.params.conversationId),
    );
    res.json({ message: "Conversation deleted" });
  } catch (err) {
    next(err);
  }
}

export async function sendMessage(req, res, next) {
  try {
    const data = await assistantService.sendAssistantMessage(
      req.workspaceId,
      req.user.id,
      Number(req.params.conversationId),
      req.body,
    );
    res.json(data);
  } catch (err) {
    next(err);
  }
}
