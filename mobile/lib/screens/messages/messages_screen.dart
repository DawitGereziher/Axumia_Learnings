import 'package:flutter/material.dart';
import '../../core/constants/api_constants.dart';
import '../../core/constants/app_colors.dart';
import '../../core/network/api_client.dart';
import '../../l10n/app_localizations.dart';
import 'conversation_screen.dart';
import 'messages_api.dart';

/// Conversations, most recent first (platform checklist part 26).
class MessagesScreen extends StatefulWidget {
  const MessagesScreen({super.key});

  @override
  State<MessagesScreen> createState() => _MessagesScreenState();
}

class _MessagesScreenState extends State<MessagesScreen> {
  List<Map> _rows = const [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final res = await ApiClient.get(ApiConstants.conversations);
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (res.isSuccess && res.data is Map && (res.data as Map)['data'] is List) {
        _rows = ((res.data as Map)['data'] as List).whereType<Map>().toList();
        _error = null;
      } else {
        _error = res.errorMessage ?? AppLocalizations.of(context).messagesLoadFailed;
      }
    });
  }

  String _about(AppLocalizations l10n, Map c) {
    final type = '${c['context_type']}';
    final title = '${c['context_title'] ?? ''}';
    if (type == 'booking') {
      final when = DateTime.tryParse(title)?.toLocal();
      if (when == null) return l10n.messagesAboutBookingNoTime;
      final loc = MaterialLocalizations.of(context);
      return l10n.messagesAboutBooking
          .replaceAll('{when}', '${loc.formatMediumDate(when)} ${loc.formatTimeOfDay(TimeOfDay.fromDateTime(when))}');
    }
    if (type == 'help_request') return l10n.messagesAboutHelpRequest.replaceAll('{title}', title);
    return l10n.messagesAboutCourse.replaceAll('{title}', title);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(title: Text(l10n.messagesTitle), backgroundColor: AppColors.background),
      body: RefreshIndicator(
        onRefresh: _load,
        child: _loading
            ? const Center(child: CircularProgressIndicator())
            : _error != null
                ? ListView(children: [Padding(padding: const EdgeInsets.all(24), child: Text(_error!, style: const TextStyle(color: AppColors.error)))])
                : _rows.isEmpty
                    ? ListView(children: [
                        Padding(
                          padding: const EdgeInsets.all(32),
                          child: Column(children: [
                            const Icon(Icons.forum_outlined, size: 40, color: AppColors.textMuted),
                            const SizedBox(height: 12),
                            Text(l10n.messagesEmptyTitle, style: const TextStyle(fontWeight: FontWeight.w700)),
                            const SizedBox(height: 6),
                            Text(l10n.messagesEmptyBody, textAlign: TextAlign.center, style: const TextStyle(color: AppColors.textMuted, fontSize: 13)),
                          ]),
                        ),
                      ])
                    : ListView.separated(
                        itemCount: _rows.length,
                        separatorBuilder: (context, index) => const Divider(height: 1, color: AppColors.cardBorder),
                        itemBuilder: (ctx, i) {
                          final c = _rows[i];
                          final unread = int.tryParse('${c['unread']}') ?? 0;
                          final last = c['last_message'] is Map ? c['last_message'] as Map : null;
                          final preview = last == null || last['body'] == null
                              ? l10n.messagesRemovedShort
                              : '${last['from_me'] == true ? l10n.messagesYouPrefix : ''}${last['body']}';
                          return ListTile(
                            title: Text(MessagesApi.name(c['other'], l10n.messagesSomeone), style: TextStyle(fontWeight: unread > 0 ? FontWeight.w800 : FontWeight.w600)),
                            subtitle: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                              Text(_about(l10n, c), style: const TextStyle(fontSize: 11, color: AppColors.textMuted)),
                              Text(preview, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13)),
                            ]),
                            trailing: unread > 0
                                ? Semantics(
                                    label: l10n.messagesUnreadCount.replaceAll('{count}', '$unread'),
                                    child: CircleAvatar(radius: 11, backgroundColor: AppColors.primary, child: Text('$unread', style: const TextStyle(fontSize: 11, color: Colors.white))),
                                  )
                                : null,
                            onTap: () async {
                              await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => ConversationScreen(conversationId: '${c['id']}')));
                              _load();
                            },
                          );
                        },
                      ),
      ),
    );
  }
}
