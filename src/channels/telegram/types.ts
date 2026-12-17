/** The parts of a Telegram update the channel reads. Telegram sends more fields; the rest is ignored. */

export interface TgChat {
	id: number;
}

export interface TgPhoto {
	file_id: string;
	file_size?: number;
}

export interface TgMessage {
	message_id: number;
	chat: TgChat;
	/** When you sent it: seconds since 1970, UTC. */
	date: number;
	text?: string;
	photo?: TgPhoto[];
	reply_to_message?: { message_id: number; chat: TgChat };
}

export interface TgCallback {
	id: string;
	data?: string;
	message?: { message_id: number; chat: TgChat };
}

export interface TgUpdate {
	update_id: number;
	message?: TgMessage;
	callback_query?: TgCallback;
}
