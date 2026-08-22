// dsh-deepseek-quota — browser half.
//
// A floating card pinned to the bottom-right corner of the dsh web GUI
// (registered into the frame-wide `shell.overlay` slot — additive, above
// every column, click-through until the card opts back into pointer events).
// It polls the host route `/api/deepseek-balance` (see lib/index.js) every
// minute and shows the remaining DeepSeek API balance plus today's
// consumption, with a manual refresh button and explicit error states.
// Styling uses only `--dsw-*` theme tokens that exist in the shipped theme
// build, so it follows light/dark mode.
window.__ModuleLoader__.load({
	id: "dsh-deepseek-quota",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react = require("react");
		let jsxRuntime = require("react/jsx-runtime");
		const { useState, useEffect, useCallback, useRef } = react;
		const { jsx, jsxs, Fragment } = jsxRuntime;

		// ---- constants -------------------------------------------------
		const POLL_MS = 60 * 1000;
		const BALANCE_PATH = "/api/deepseek-balance";

		// ---- small helpers ---------------------------------------------
		function currencySymbol(code) {
			switch (code) {
				case "CNY": return "¥";
				case "USD": return "$";
				case "EUR": return "€";
				case "JPY": return "¥";
				case "HKD": return "HK$";
				default: return code ? `${code} ` : "";
			}
		}

		function formatBalance(value, currency) {
			const symbol = currencySymbol(currency);
			return `${symbol}${String(value)}`;
		}

		// 隐私模式下的金额遮罩：隐藏具体数字，只保留货币符号（余额、消费、赠送、充值共用）。
		function maskAmount(value, currency, hidden) {
			return hidden ? `${currencySymbol(currency)}••••` : formatBalance(value, currency);
		}

		// 费用展示：按量级选择小数位，避免 ¥0.000000… 长尾（参考 dsh-web-billing）。
		function formatCost(value, currency) {
			const symbol = currencySymbol(currency);
			if (!Number.isFinite(value) || value <= 0) return `${symbol}0`;
			if (value >= 100) return `${symbol}${value.toFixed(0)}`;
			if (value >= 1) return `${symbol}${value.toFixed(2)}`;
			if (value >= 0.01) return `${symbol}${value.toFixed(3)}`;
			return `${symbol}${value.toPrecision(2)}`;
		}

		// 千分位格式化 token 数。
		function formatTokens(value) {
			return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
		}

		// 单价展示（¥/M，CNY 计价）。
		function formatRate(rate) {
			const n = rate >= 1 ? rate.toFixed(2) : rate.toFixed(3);
			return `¥${n}/M`;
		}

		function formatTime(date) {
			const hh = String(date.getHours()).padStart(2, "0");
			const mm = String(date.getMinutes()).padStart(2, "0");
			const ss = String(date.getSeconds()).padStart(2, "0");
			return `${hh}:${mm}:${ss}`;
		}

		// 把峰谷时段窗口（如 [[9,12],[14,18]]）格式化为 "09:00–12:00 / 14:00–18:00"。
		function formatWindows(windows) {
			if (!Array.isArray(windows) || windows.length === 0) return "";
			return windows
				.map((window) => {
					const start = Array.isArray(window) ? window[0] : void 0;
					const end = Array.isArray(window) ? window[1] : void 0;
					if (typeof start !== "number" || typeof end !== "number") return null;
					const pad = (h) => String(h).padStart(2, "0");
					return `${pad(start)}:00–${pad(end)}:00`;
				})
				.filter(Boolean)
				.join(" / ");
		}

		async function fetchBalance() {
			const res = await fetch(BALANCE_PATH, { cache: "no-store" });
			let body = null;
			try {
				body = await res.json();
			} catch {}
			if (!res.ok) {
				const message =
					body && typeof body.message === "string"
						? body.message
						: `请求失败（HTTP ${res.status}）`;
				const error = new Error(message);
				error.code = body && typeof body.error === "string" ? body.error : `http-${res.status}`;
				throw error;
			}
			// New host shape: { ok, balance, todayConsumed }. Older host:
			// the raw provider payload verbatim. Accept both.
			const payload = body && typeof body === "object" && body.balance ? body.balance : body;
			const todayConsumed =
				body && typeof body === "object" && typeof body.todayConsumed === "number"
					? body.todayConsumed
					: null;
			const pricing = body && typeof body === "object" && body.pricing ? body.pricing : null;
			return { payload, todayConsumed, pricing };
		}

		// ---- inline styles ---------------------------------------------
		const card = {
			position: "absolute",
			right: 16,
			bottom: 16,
			zIndex: 30,
			pointerEvents: "auto",
			boxSizing: "border-box",
			width: 240,
			borderRadius: 12,
			border: "1px solid var(--dsw-alias-border-l2)",
			background: "var(--dsw-alias-bg-overlay)",
			boxShadow: "0 4px 16px rgba(0, 0, 0, 0.16)",
			color: "var(--dsw-alias-label-primary)",
			fontSize: 12,
			lineHeight: "18px",
			padding: "8px 10px",
			display: "flex",
			flexDirection: "column",
			gap: 2
		};

		const headerRow = {
			display: "flex",
			alignItems: "center",
			gap: 6,
			height: 20
		};

		const title = {
			flex: 1,
			minWidth: 0,
			display: "flex",
			alignItems: "center",
			gap: 6,
			fontWeight: 600,
			whiteSpace: "nowrap",
			overflow: "hidden",
			textOverflow: "ellipsis"
		};

		const refreshButton = {
			flex: "none",
			display: "inline-flex",
			alignItems: "center",
			justifyContent: "center",
			width: 20,
			height: 20,
			border: 0,
			borderRadius: 6,
			padding: 0,
			background: "transparent",
			color: "var(--dsw-alias-label-secondary)",
			cursor: "pointer"
		};

		// 折叠后的钱包小图标：右下角圆形按钮，点击展开完整卡片。
		const collapsedCard = {
			position: "absolute",
			right: 16,
			bottom: 16,
			zIndex: 30,
			boxSizing: "border-box",
			width: 40,
			height: 40,
			borderRadius: 12,
			border: "1px solid var(--dsw-alias-border-l2)",
			background: "var(--dsw-alias-bg-overlay)",
			boxShadow: "0 4px 16px rgba(0, 0, 0, 0.16)",
			color: "var(--dsw-alias-label-primary)",
			display: "flex",
			alignItems: "center",
			justifyContent: "center",
			cursor: "pointer"
		};

		const balanceRow = {
			display: "flex",
			alignItems: "baseline",
			gap: 6
		};

		const balanceValue = {
			fontSize: 20,
			lineHeight: "26px",
			fontWeight: 700,
			fontVariantNumeric: "tabular-nums",
			whiteSpace: "nowrap"
		};

		const statusChip = {
			flex: "none",
			borderRadius: 999,
			padding: "0 6px",
			fontSize: 10,
			lineHeight: "16px"
		};

		const consumedRow = {
			display: "flex",
			alignItems: "center",
			gap: 4,
			color: "var(--dsw-alias-label-secondary)",
			fontSize: 11,
			lineHeight: "16px",
			fontVariantNumeric: "tabular-nums",
			whiteSpace: "nowrap"
		};

		const convCostRow = {
			display: "flex",
			alignItems: "center",
			gap: 4,
			color: "var(--dsw-alias-label-primary)",
			fontSize: 12,
			lineHeight: "18px",
			fontWeight: 600,
			fontVariantNumeric: "tabular-nums",
			whiteSpace: "nowrap"
		};

		const convCostLabel = {
			color: "var(--dsw-alias-label-secondary)",
			fontWeight: 400
		};

		const infoIcon = {
			flex: "none",
			display: "inline-flex",
			alignItems: "center",
			justifyContent: "center",
			width: 14,
			height: 14,
			borderRadius: "50%",
			color: "var(--dsw-alias-label-secondary)",
			cursor: "help",
			verticalAlign: "middle"
		};

		const tipBox = {
			position: "absolute",
			bottom: "calc(100% + 8px)",
			right: 0,
			zIndex: 40,
			boxSizing: "border-box",
			width: 310,
			borderRadius: 10,
			border: "1px solid var(--dsw-alias-border-l2)",
			background: "var(--dsw-alias-bg-overlay)",
			boxShadow: "0 8px 24px rgba(0, 0, 0, 0.18)",
			padding: "8px 10px",
			fontSize: 11,
			lineHeight: "18px",
			color: "var(--dsw-alias-label-primary)",
			display: "flex",
			flexDirection: "column",
			gap: 2
		};

		const tipTitle = {
			fontWeight: 600,
			fontSize: 12,
			lineHeight: "18px",
			marginBottom: 2,
			fontVariantNumeric: "tabular-nums"
		};

		const tipRow = {
			display: "flex",
			alignItems: "baseline",
			justifyContent: "space-between",
			gap: 8,
			fontVariantNumeric: "tabular-nums"
		};

		const tipLabel = {
			color: "var(--dsw-alias-label-secondary)",
			flex: "none",
			whiteSpace: "nowrap"
		};

		const tipFormula = {
			color: "var(--dsw-alias-label-primary)",
			textAlign: "right",
			whiteSpace: "nowrap",
			overflow: "hidden",
			textOverflow: "ellipsis"
		};

		const tipFooter = {
			color: "var(--dsw-alias-label-secondary)",
			fontSize: 10,
			lineHeight: "16px",
			marginTop: 2,
			borderTop: "1px solid var(--dsw-alias-border-l1)",
			paddingTop: 4,
			fontVariantNumeric: "tabular-nums"
		};

		const metaRow = {
			display: "flex",
			alignItems: "center",
			gap: 8,
			color: "var(--dsw-alias-label-secondary)",
			fontSize: 11,
			lineHeight: "16px",
			whiteSpace: "nowrap",
			overflow: "hidden"
		};

		const metaItem = {
			display: "flex",
			alignItems: "center",
			gap: 4,
			fontVariantNumeric: "tabular-nums",
			minWidth: 0,
			overflow: "hidden",
			textOverflow: "ellipsis"
		};

		const updatedRow = {
			color: "var(--dsw-alias-label-secondary)",
			fontSize: 10,
			lineHeight: "14px",
			display: "flex",
			alignItems: "center",
			gap: 4,
			fontVariantNumeric: "tabular-nums"
		};

		const periodRow = {
			display: "flex",
			alignItems: "center",
			gap: 4,
			fontSize: 11,
			lineHeight: "16px",
			color: "var(--dsw-alias-label-secondary)",
			fontVariantNumeric: "tabular-nums",
			whiteSpace: "nowrap",
			overflow: "hidden",
			textOverflow: "ellipsis"
		};

		const periodDot = {
			flex: "none",
			width: 8,
			height: 8,
			borderRadius: "50%"
		};

		const periodLabel = {
			fontWeight: 600,
			whiteSpace: "nowrap"
		};

		const periodMeta = {
			color: "var(--dsw-alias-label-secondary)",
			whiteSpace: "nowrap"
		};

		const errorText = {
			color: "var(--dsw-alias-state-error-primary)",
			fontSize: 11,
			lineHeight: "16px",
			wordBreak: "break-all"
		};

		const loadingText = {
			color: "var(--dsw-alias-label-secondary)",
			fontSize: 12,
			lineHeight: "18px"
		};

		// ---- the widget -------------------------------------------------
		function DeepSeekQuotaBadge(props) {
			const useSessions = props.useSessions;
			const [data, setData] = useState(null);
			const [phase, setPhase] = useState("loading"); // loading | ready | error
			const [message, setMessage] = useState("");
			const [updatedAt, setUpdatedAt] = useState(null);
			const [spinning, setSpinning] = useState(false);
			const [conversation, setConversation] = useState(null); // 会话费用接口的完整返回（含 breakdown）
			const [tipOpen, setTipOpen] = useState(false);
			// 隐私模式：隐藏余额/消费的具体金额（眼睛按钮），刷新后保持。
			const [hidden, setHidden] = useState(() => {
				try { return localStorage.getItem("dsh-quota-hidden") === "1"; } catch { return false; }
			});
			const toggleHidden = () => {
				setHidden((v) => {
					const next = !v;
					try { localStorage.setItem("dsh-quota-hidden", next ? "1" : "0"); } catch {}
					return next;
				});
			};
			// 折叠模式：卡片收缩为右下角钱包小图标，点击展开，刷新后保持。
			const [collapsed, setCollapsed] = useState(() => {
				try { return localStorage.getItem("dsh-quota-collapsed") === "1"; } catch { return false; }
			});
			const toggleCollapsed = () => {
				setCollapsed((v) => {
					const next = !v;
					try { localStorage.setItem("dsh-quota-collapsed", next ? "1" : "0"); } catch {}
					return next;
				});
			};
			const mounted = useRef(true);

			// 当前会话 id（SessionListState.current，由框架标准属性注入）。
			const currentSessionId = typeof useSessions === "function" ? useSessions((s) => s.current) : void 0;

			// 轮询当前对话费用（宿主按会话日志回放计价，5s 一次，本地路由开销可忽略）。
			useEffect(() => {
				if (currentSessionId === void 0) {
					setConversation(null);
					return;
				}
				let cancelled = false;
				const loadCost = async () => {
					try {
						const res = await fetch(`/api/deepseek-session-cost?sessionId=${encodeURIComponent(currentSessionId)}`, { cache: "no-store" });
						const body = await res.json();
						if (cancelled || body === null || typeof body !== "object" || body.ok !== true) return;
						setConversation(body);
					} catch {}
				};
				loadCost();
				const timer = setInterval(loadCost, 5000);
				return () => {
					cancelled = true;
					clearInterval(timer);
				};
			}, [currentSessionId]);

			const load = useCallback(async () => {
				setSpinning(true);
				try {
					const result = await fetchBalance();
					if (!mounted.current) return;
					setData(result);
					setPhase("ready");
					setMessage("");
					setUpdatedAt(new Date());
				} catch (error) {
					if (!mounted.current) return;
					setPhase("error");
					setMessage(error instanceof Error ? error.message : String(error));
				} finally {
					if (mounted.current) setSpinning(false);
				}
			}, []);

			useEffect(() => {
				mounted.current = true;
				load();
				const timer = setInterval(load, POLL_MS);
				return () => {
					mounted.current = false;
					clearInterval(timer);
				};
			}, [load]);

			const payload = data ? data.payload : null;
			const balance = payload && Array.isArray(payload.balance_infos) ? payload.balance_infos[0] : null;
			const available = payload ? payload.is_available !== false : null;
			const currency = balance ? balance.currency : "CNY";
			const todayConsumed = data ? data.todayConsumed : null;

			// 当前峰谷时段（宿主按当前时间判定并随余额接口下发）。
			const pricing = data && data.pricing ? data.pricing : null;
			const periodMode = pricing ? pricing.mode : null;
			const periodColor =
				periodMode === "peak"
					? "var(--dsw-alias-state-error-primary)"
					: periodMode === "offPeak"
						? "var(--dsw-alias-state-success-primary)"
						: "var(--dsw-alias-label-secondary)";
			const periodLabelText =
				periodMode === "peak"
					? "高峰时段"
					: periodMode === "offPeak"
						? "空闲时段"
						: "常规计价";
			const periodMetaText =
				periodMode === "flat"
					? "无峰谷差价"
					: pricing && Array.isArray(pricing.peakWindows)
						? formatWindows(pricing.peakWindows)
						: "";
			const periodTip =
				periodMode === "peak"
					? `当前为高峰时段（北京时间 ${periodMetaText}），模型按高峰价计费，费用较高。`
					: periodMode === "offPeak"
						? "当前为空闲时段（北京时间非高峰），模型按空闲价计费，约为高峰价一半。"
						: "当前为常规计价时段，无峰谷差价。";

			const conversationCost = conversation && typeof conversation.cost === "number" ? conversation.cost : null;
			const breakdown = conversation && Array.isArray(conversation.breakdown) ? conversation.breakdown : null;
			const formulaLines = breakdown ? breakdown.filter((b) => b !== null && typeof b === "object" && b.tokens > 0) : [];

			const stateColor =
				phase === "error"
					? "var(--dsw-alias-state-error-primary)"
					: available === false
						? "var(--dsw-alias-state-error-primary)"
						: "var(--dsw-alias-state-success-primary)";

			let chip = null;
			if (phase === "ready") {
				chip = jsx("span", {
					style: {
						...statusChip,
						color: stateColor,
						background: "var(--dsw-alias-interactive-bg-hover)"
					},
					children: available === false ? "不可用" : "可用"
				});
			} else if (phase === "error") {
				chip = jsx("span", {
					style: { ...statusChip, color: stateColor },
					children: "错误"
				});
			}

			const dot = jsx("span", {
				style: {
					flex: "none",
					width: 8,
					height: 8,
					borderRadius: "50%",
					background: phase === "loading" ? "var(--dsw-alias-label-secondary)" : stateColor
				},
				"aria-hidden": true
			});

			const refreshIcon = jsx("svg", {
				width: 13,
				height: 13,
				viewBox: "0 0 16 16",
				fill: "none",
				style: spinning ? { animation: "dsh-quota-spin 0.8s linear infinite" } : void 0,
				children: jsx("path", {
					d: "M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 1.5v3h-3",
					stroke: "currentColor",
					strokeWidth: 1.5,
					strokeLinecap: "round",
					strokeLinejoin: "round"
				})
			});

			// 眼睛图标：隐私模式下显示斜杠遮眼，正常显示睁眼。
			const eyeIcon = jsx("svg", {
				width: 13,
				height: 13,
				viewBox: "0 0 16 16",
				fill: "none",
				children: jsxs(Fragment, {
					children: hidden
						? [
							jsx("path", { d: "M2 8s2.5-4 6-4 6 4 6 4-2.5 4-6 4-6-4-6-4z", stroke: "currentColor", strokeWidth: 1.3 }),
							jsx("path", { d: "M3.5 3.5l9 9", stroke: "currentColor", strokeWidth: 1.4, strokeLinecap: "round" })
						]
						: [
							jsx("path", { d: "M2 8s2.5-4 6-4 6 4 6 4-2.5 4-6 4-6-4-6-4z", stroke: "currentColor", strokeWidth: 1.3 }),
							jsx("circle", { cx: 8, cy: 8, r: 1.6, fill: "currentColor" })
						]
				})
			});

			// 钱包图标：折叠后的占位视觉。
			const walletIcon = jsx("svg", {
				width: 20,
				height: 20,
				viewBox: "0 0 24 24",
				fill: "none",
				children: jsxs(Fragment, {
					children: [
						jsx("path", { d: "M3 7a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z", stroke: "currentColor", strokeWidth: 1.5 }),
						jsx("path", { d: "M3 8h18", stroke: "currentColor", strokeWidth: 1.5 }),
						jsx("path", { d: "M16 13h1.5", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round" })
					]
				})
			});

			if (collapsed) {
				return jsx("button", {
					type: "button",
					"data-plugin": "dsh-deepseek-quota",
					"aria-label": "展开 DeepSeek 额度卡片",
					title: balance ? `DeepSeek 额度 ${formatBalance(balance.total_balance, currency)}` : "展开 DeepSeek 额度卡片",
					style: collapsedCard,
					onClick: toggleCollapsed,
					children: walletIcon
				});
			}

			return jsx("div", {
				role: "status",
				"aria-live": "polite",
				"data-plugin": "dsh-deepseek-quota",
				title: "DeepSeek API 额度",
				style: card,
				children: jsxs(Fragment, {
					children: [
						jsxs("div", {
							style: headerRow,
							children: [
								dot,
								jsx("span", { style: title, children: "DeepSeek 额度" }),
								jsx("button", {
									type: "button",
									style: refreshButton,
									"aria-label": "刷新额度",
									title: "刷新",
									disabled: spinning,
									onClick: () => { load(); },
									children: refreshIcon
								}),
								jsx("button", {
									type: "button",
									style: refreshButton,
									"aria-label": hidden ? "显示余额" : "隐藏余额",
									title: hidden ? "显示余额" : "隐藏余额",
									onClick: toggleHidden,
									children: eyeIcon
								}),
								jsx("button", {
									type: "button",
									style: refreshButton,
									"aria-label": "折叠为钱包图标",
									title: "折叠为钱包图标",
									onClick: toggleCollapsed,
									children: jsx("svg", {
										width: 13,
										height: 13,
										viewBox: "0 0 16 16",
										fill: "none",
										children: jsx("path", {
											d: "M4 10l4-4 4 4",
											stroke: "currentColor",
											strokeWidth: 1.5,
											strokeLinecap: "round",
											strokeLinejoin: "round"
										})
									})
								})
							]
						}),
						phase === "loading"
							? jsx("div", { style: loadingText, children: "加载中…" })
							: phase === "error"
								? jsx("div", {
									style: errorText,
									title: message,
									children: message
								})
								: jsxs(Fragment, {
									children: [
										jsxs("div", {
											style: balanceRow,
											children: [
												jsx("span", { style: balanceValue, children: balance ? maskAmount(balance.total_balance, currency, hidden) : "—" }),
												chip
											]
										}),
										pricing
											? jsx("div", {
												style: periodRow,
												title: periodTip,
												children: jsxs(Fragment, {
													children: [
														jsx("span", { style: { ...periodDot, background: periodColor }, "aria-hidden": true }),
														jsx("span", { style: { ...periodLabel, color: periodColor }, children: periodLabelText }),
														periodMetaText !== ""
															? jsx("span", { style: periodMeta, children: `· ${periodMetaText}` })
															: null
													]
												})
											})
											: null,
										currentSessionId !== void 0 && conversationCost !== null
											? jsxs("div", {
												style: convCostRow,
												children: [
													jsx("span", { style: convCostLabel, children: "当前对话费用" }),
													jsx("span", { children: formatCost(conversationCost, currency) }),
													jsx("span", {
														role: "button",
														tabIndex: 0,
														"aria-label": "查看当前对话费用计算公式",
														title: "查看计算公式",
														style: infoIcon,
														onMouseEnter: () => { setTipOpen(true); },
														onMouseLeave: () => { setTipOpen(false); },
														onFocus: () => { setTipOpen(true); },
														onBlur: () => { setTipOpen(false); },
														children: jsx("svg", {
															width: 13,
															height: 13,
															viewBox: "0 0 16 16",
															fill: "none",
															children: jsxs(Fragment, {
																children: [
																	jsx("circle", { cx: 8, cy: 8, r: 6.5, stroke: "currentColor", strokeWidth: 1.3 }),
																	jsx("path", { d: "M8 5v3.6", stroke: "currentColor", strokeWidth: 1.4, strokeLinecap: "round" }),
																	jsx("circle", { cx: 8, cy: 11.2, r: 0.9, fill: "currentColor" })
																]
															})
														})
													})
												]
											})
											: null,
										tipOpen && currentSessionId !== void 0 && conversationCost !== null && formulaLines.length > 0
											? jsx("div", {
												role: "tooltip",
												style: tipBox,
												children: jsxs(Fragment, {
													children: [
														jsx("div", { style: tipTitle, children: `当前对话费用 = ${formatCost(conversationCost, currency)}` }),
														...formulaLines.map((b) => jsxs("div", {
															style: tipRow,
															children: [
																jsx("span", { style: tipLabel, children: b.label }),
																jsx("span", {
																	style: tipFormula,
																	children: `${formatTokens(b.tokens)} tok × ${formatRate(b.rate)} = ${formatCost(b.subtotal, currency)}`
																})
															]
														}, b.label)),
														jsx("div", {
															style: tipFooter,
															children: `合计 ${formatCost(conversationCost, currency)} · 按消息时刻官方价格表计价（含峰谷）`
														})
													]
												})
											})
											: null,
										todayConsumed !== null
											? jsx("div", {
												style: consumedRow,
												children: `今日${data.todayConsumedSource === "official" ? "已消费" : "约消费"} ${formatBalance(todayConsumed, currency)}`
											})
											: null,
										jsxs("div", {
											style: metaRow,
											children: [
												jsx("span", { style: metaItem, children: `赠送 ${balance ? formatBalance(balance.granted_balance, currency) : "—"}` }),
												jsx("span", { children: "·" }),
												jsx("span", { style: metaItem, children: `充值 ${balance ? formatBalance(balance.topped_up_balance, currency) : "—"}` })
											]
										}),
										updatedAt
											? jsx("div", { style: updatedRow, children: `更新于 ${formatTime(updatedAt)}` })
											: null
									]
								})
					]
				})
			});
		}

		// ---- client plugin body -----------------------------------------
		const inject = ["slots"];

		function apply(ctx) {
			ctx.slots.inject("shell.overlay", () => ctx.slots.register({
				name: "shell.overlay",
				id: "deepseek-quota",
				order: 100,
				label: "DeepSeek 额度"
			}, DeepSeekQuotaBadge));
		}

		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});
