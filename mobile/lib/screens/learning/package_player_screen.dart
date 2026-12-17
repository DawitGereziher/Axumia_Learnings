import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:webview_flutter/webview_flutter.dart';
import '../../core/constants/api_constants.dart';
import '../../core/constants/app_colors.dart';
import '../../core/network/api_client.dart';

/// Plays a SCORM 1.2, SCORM 2004 or cmi5 lesson (phase 5). The package runs on the separate
/// content host, never with the app's session: the launch address carries a one-off token, and
/// the content saves progress to the server itself. Links to other sites open in the browser.
class PackagePlayerScreen extends StatefulWidget {
  final String lessonId;
  final String title;

  const PackagePlayerScreen({super.key, required this.lessonId, required this.title});

  @override
  State<PackagePlayerScreen> createState() => _PackagePlayerScreenState();
}

class _PackagePlayerScreenState extends State<PackagePlayerScreen> {
  WebViewController? _controller;
  String? _error;
  int _progress = 0;

  @override
  void initState() {
    super.initState();
    _launch();
  }

  Future<void> _launch() async {
    setState(() {
      _error = null;
      _controller = null;
    });
    final res = await ApiClient.post(ApiConstants.packageLaunch(widget.lessonId));
    if (!mounted) return;
    final data = res.data;
    final url = data is Map ? data['url']?.toString() : null;
    final origin = data is Map ? data['frameOrigin']?.toString() : null;
    if (!res.isSuccess || url == null || origin == null) {
      setState(() => _error = res.errorMessage ?? 'This lesson could not be started.');
      return;
    }
    final contentHost = Uri.parse(origin).host;
    final controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(Colors.white)
      ..setNavigationDelegate(
        NavigationDelegate(
          onProgress: (p) {
            if (mounted) setState(() => _progress = p);
          },
          onNavigationRequest: (request) {
            final target = Uri.tryParse(request.url);
            if (target == null) return NavigationDecision.prevent;
            if (target.scheme == 'about' || target.scheme == 'blob' || target.scheme == 'data') {
              return NavigationDecision.navigate;
            }
            if (target.host == contentHost) return NavigationDecision.navigate;
            if (target.scheme == 'https' || target.scheme == 'http') {
              launchUrl(target, mode: LaunchMode.externalApplication);
            }
            return NavigationDecision.prevent;
          },
        ),
      )
      ..loadRequest(Uri.parse(url));
    setState(() => _controller = controller);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        title: Text(widget.title, overflow: TextOverflow.ellipsis),
        bottom: _controller != null && _progress < 100
            ? PreferredSize(
                preferredSize: const Size.fromHeight(2),
                child: LinearProgressIndicator(value: _progress / 100, minHeight: 2),
              )
            : null,
      ),
      body: SafeArea(
        child: _error != null
            ? Center(
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        _error!,
                        textAlign: TextAlign.center,
                        style: const TextStyle(color: AppColors.textMuted),
                      ),
                      const SizedBox(height: 16),
                      ElevatedButton(onPressed: _launch, child: const Text('Try again')),
                    ],
                  ),
                ),
              )
            : _controller == null
                ? const Center(child: CircularProgressIndicator())
                : WebViewWidget(controller: _controller!),
      ),
    );
  }
}
