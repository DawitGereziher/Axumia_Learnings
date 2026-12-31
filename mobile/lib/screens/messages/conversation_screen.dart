import 'dart:async';
import 'package:flutter/material.dart';
import '../../core/constants/api_constants.dart';
import '../../core/constants/app_colors.dart';
import '../../core/network/api_client.dart';
import '../../l10n/app_localizations.dart';
import 'messages_api.dart';

/// One conversation: messages oldest first, send, remove your own, report theirs, block
/// (platform checklist part 26). Checks for new messages every 10 seconds while open.
class ConversationScreen extends StatefulWidget {
  final String conversationId;
  const ConversationScreen({super.key, required this.conversationId});

  @override
  State<ConversationScreen> createState() => _ConversationScreenState();
}

class _ConversationScreenState extends State<ConversationScreen> {
  Map? _thread;
  List<Map> _messages = const [];
  String? _error;
  bool _sending = false;
  final _input = TextEditingController();
  final _scroll = ScrollController();
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _load(scroll: true);
    _timer = Timer.periodic(const Duration(seconds: 10), (_) => _load());
  }

  @override
  void dispose() {
    _timer?.cancel();
    _input.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _load({bool scroll = false}) async {
    final res = await ApiClient.get(ApiConstants.conversation(widget.conversationId));
    if (!mounted) return;
    if (!res.isSuccess || res.data is! Map) {
      setState(() => _error = res.errorMessage ?? AppLocalizations.of(context).messagesLoadFailed);
      return;
    }
    final data = res.data as Map;
    final fresh = data['messages'] is List ? (data['messages'] as List).whereType<Map>().toList() : <Map>[];
    final grew = fresh.length != _messages.length;
    setState(() {
      _thread = data;
      _messages = fresh;
      _error = null;
    });
    ApiClient.post(ApiConstants.conversationRead(widget.conversationId));
    if (scroll || grew) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (_scroll.hasClients) _scroll.jumpTo(_scroll.position.maxScrollExtent);
      });
    }
  }

  void _say(String text, {bool bad = false}) {
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text), backgroundColor: bad ? AppColors.error : AppColors.success));
  }

  Future<void> _send() async {
    final text = _input.text.trim();
    if (text.isEmpty) return;
    setState(() => _sending = true);
    final res = await ApiClient.post(ApiConstants.conversationMessages(widget.conversationId), body: {'body': text});
    if (!mounted) return;
    setState(() => _sending = false);
    if (res.isSuccess) {
      _input.clear();
      _load(scroll: true);
    } else {
      _say(res.errorMessage ?? AppLocalizations.of(context).messagesSendFailed, bad: true);
    }
  }

  Future<void> _remove(String id) async {
    final l10n = AppLocalizations.of(context);
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        content: Text(l10n.messagesRemoveConfirm),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(l10n.cancel)),
          TextButton(onPressed: () => Navigator.pop(ctx, true), child: Text(l10n.messagesRemove)),
        ],
      ),
    );
    if (ok != true) return;
    final res = await ApiClient.delete(ApiConstants.message(id));
    if (!mounted) return;
    if (!res.isSuccess) _say(res.errorMessage ?? l10n.messagesRemoveFailed, bad: true);
    _load();
  }

  Future<void> _report(String id) async {
    final l10n = AppLocalizations.of(context);
    final reason = await showDialog<String>(
      context: context,
      builder: (ctx) => SimpleDialog(
        title: Text(l10n.messagesReportReason),
        children: [
          for (final r in reportReasons)
            SimpleDialogOption(onPressed: () => Navigator.pop(ctx, r), child: Text(_reasonLabel(l10n, r))),
        ],
      ),
    );
    if (reason == null) return;
    final res = await ApiClient.post(ApiConstants.reportMessage(id), body: {'reason': reason});
    if (!mounted) return;
    _say(res.isSuccess ? l10n.messagesReported : (res.errorMessage ?? l10n.messagesReportFailed), bad: !res.isSuccess);
  }

  String _reasonLabel(AppLocalizations l10n, String r) {
    switch (r) {
      case 'harassment':
        return l10n.messagesReasonHarassment;
      case 'spam':
        return l10n.messagesReasonSpam;
      case 'scam':
        return l10n.messagesReasonScam;
      case 'inappropriate':
        return l10n.messagesReasonInappropriate;
      case 'off_platform_payment':
        return l10n.messagesReasonOffPlatform;
      default:
        return l10n.messagesReasonOther;
    }
  }

  Future<void> _toggleBlock() async {
    final l10n = AppLocalizations.of(context);
    final other = _thread?['other'];
    if (other is! Map) return;
    final blocking = _thread?['blocked_by_me'] != true;
    if (blocking) {
      final ok = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          content: Text(l10n.messagesBlockConfirm.replaceAll('{name}', MessagesApi.name(other, l10n.messagesSomeone))),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(l10n.cancel)),
            TextButton(onPressed: () => Navigator.pop(ctx, true), child: Text(l10n.messagesBlock)),
          ],
        ),
      );
      if (ok != true) return;
    }
    final path = ApiConstants.blockUser('${other['id']}');
    final res = blocking ? await ApiClient.post(path) : await ApiClient.delete(path);
    if (!mounted) return;
    _say(res.isSuccess ? (blocking ? l10n.messagesBlocked : l10n.messagesUnblocked) : (res.errorMessage ?? l10n.messagesBlockFailed), bad: !res.isSuccess);
    _load();
  }

  String _removedText(AppLocalizations l10n, String? by) {
    if (by == 'admin') return l10n.messagesRemovedByAdmin;
    if (by == 'deleted') return l10n.messagesRemovedDeleted;
    return l10n.messagesRemoved;
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final t = _thread;
    final name = MessagesApi.name(t?['other'], l10n.messagesSomeone);
    final canSend = t?['can_send'] == true;
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        backgroundColor: AppColors.background,
        title: Text(name),
        actions: [
          if (t != null)
            TextButton.icon(
              onPressed: _toggleBlock,
              icon: const Icon(Icons.block, size: 18),
              label: Text(t['blocked_by_me'] == true ? l10n.messagesUnblock : l10n.messagesBlock),
            ),
        ],
      ),
      body: t == null
          ? Center(child: _error != null ? Text(_error!, style: const TextStyle(color: AppColors.error)) : const CircularProgressIndicator())
          : Column(children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 4),
                child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  const Icon(Icons.shield_outlined, size: 16, color: AppColors.textMuted),
                  const SizedBox(width: 6),
                  Expanded(child: Text(l10n.messagesSafetyNote, style: const TextStyle(fontSize: 11, color: AppColors.textMuted))),
                ]),
              ),
              Expanded(
                child: ListView.builder(
                  controller: _scroll,
                  padding: const EdgeInsets.all(12),
                  itemCount: _messages.length,
                  itemBuilder: (ctx, i) {
                    final m = _messages[i];
                    final mine = m['from_me'] == true;
                    final removed = m['removed'] != null;
                    final when = DateTime.tryParse('${m['created_at']}')?.toLocal();
                    return Align(
                      alignment: mine ? Alignment.centerRight : Alignment.centerLeft,
                      child: GestureDetector(
                        onLongPress: removed ? null : () => mine ? _remove('${m['id']}') : _report('${m['id']}'),
                        child: Container(
                          constraints: BoxConstraints(maxWidth: MediaQuery.of(context).size.width * 0.78),
                          margin: const EdgeInsets.symmetric(vertical: 4),
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                          decoration: BoxDecoration(
                            color: mine ? AppColors.primary : AppColors.surface,
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(color: AppColors.cardBorder),
                          ),
                          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            Text(
                              removed ? _removedText(l10n, '${m['removed']}') : '${m['body']}',
                              style: TextStyle(color: mine ? Colors.white : AppColors.textPrimary, fontStyle: removed ? FontStyle.italic : FontStyle.normal),
                            ),
                            if (when != null)
                              Text(
                                MaterialLocalizations.of(context).formatTimeOfDay(TimeOfDay.fromDateTime(when)),
                                style: TextStyle(fontSize: 10, color: mine ? Colors.white70 : AppColors.textMuted),
                              ),
                          ]),
                        ),
                      ),
                    );
                  },
                ),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(12, 0, 12, 4),
                child: Text(l10n.messagesLongPressHint, style: const TextStyle(fontSize: 10, color: AppColors.textMuted)),
              ),
              SafeArea(
                top: false,
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(12, 4, 12, 12),
                  child: canSend
                      ? Row(children: [
                          Expanded(
                            child: TextField(
                              controller: _input,
                              maxLength: 4000,
                              minLines: 1,
                              maxLines: 4,
                              decoration: InputDecoration(hintText: l10n.messagesPlaceholder.replaceAll('{name}', name), counterText: ''),
                            ),
                          ),
                          IconButton(
                            tooltip: l10n.messagesSend,
                            onPressed: _sending ? null : _send,
                            icon: const Icon(Icons.send_rounded, color: AppColors.primaryLight),
                          ),
                        ])
                      : Text(t['blocked_by_me'] == true ? l10n.messagesYouBlocked : l10n.messagesCantSend, style: const TextStyle(color: AppColors.textMuted)),
                ),
              ),
            ]),
    );
  }
}
